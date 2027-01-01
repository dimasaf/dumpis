import { createHash } from 'node:crypto'
import { HTTPException } from 'hono/http-exception'
import type { Pool, PoolClient } from 'pg'
import sharp from 'sharp'
import { uuid } from '../src/storage/validate'
import type { Push, SyncSnapshot } from '../shared/sync'
import { validateSnapshot } from '../shared/validate'
import { transaction } from './database'

export const fileLimit = 20 * 1024 * 1024
export const pushLimit = 16 * 1024 * 1024
const accountLimit = 1024 * 1024 * 1024

type Device = { owner: string; sessionId: string }

// Serialize quota decisions with all writes for this owner, including deletion. Recheck the
// session inside the lock: a slow upload may outlive a sign-out, reset or account deletion.
async function lock(tx: PoolClient, { owner, sessionId }: Device) {
  const session = await tx.query<{ fresh: boolean }>(
    `
    SELECT s.reauthenticated AND s."createdAt" > now() - interval '5 minutes' AS fresh
    FROM "user" u JOIN session s ON s."userId" = u.id
    WHERE u.id = $1 AND s.id = $2 AND u."emailVerified" AND s."expiresAt" > now()
    FOR UPDATE OF u, s`,
    [owner, sessionId],
  )
  if (!session.rowCount) throw new HTTPException(401)
  return session.rows[0]
}

export async function deleteAccount(db: Pool, device: Device) {
  await transaction(db, async (tx) => {
    if (!(await lock(tx, device)).fresh) throw new HTTPException(403)
    await tx.query('DELETE FROM verification WHERE value = $1', [device.owner])
    await tx.query('DELETE FROM "user" WHERE id = $1', [device.owner])
  })
}

async function reserve(tx: PoolClient, owner: string, id: string) {
  await tx.query(
    `INSERT INTO workspaces (owner, id) VALUES ($1, $2)
    ON CONFLICT (id) DO NOTHING`,
    [owner, id],
  )
}

async function quota(tx: PoolClient, owner: string) {
  const result = await tx.query<{ bytes: string }>(
    `SELECT
    COALESCE((SELECT sum(bytes) FROM originals WHERE owner = $1), 0) +
    COALESCE((SELECT sum(bytes + 128::bigint * revision) FROM workspaces WHERE owner = $1), 0)
    AS bytes`,
    [owner],
  )
  if (Number(result.rows[0].bytes) > accountLimit) throw new HTTPException(413)
}

async function dimensions(content: Buffer, mime: string) {
  try {
    const image = sharp(content, { limitInputPixels: 60000000, failOn: 'warning' })
    const { format, compression, autoOrient } = await image.metadata()
    const type = format === 'heif' && compression === 'av1' ? 'avif' : format
    if (!['jpeg', 'png', 'webp', 'gif', 'avif'].includes(type) || `image/${type}` !== mime)
      throw new HTTPException(415)
    // A valid header alone is not a decodable original.
    await image.resize(1, 1).png().toBuffer()
    return autoOrient
  } catch {
    throw new HTTPException(415)
  }
}

export async function upload(
  db: Pool,
  device: Device,
  id: string,
  asset: string,
  mime: string,
  content: Buffer,
) {
  const { owner } = device
  const digest = createHash('sha256').update(content).digest()
  await transaction(db, async (tx) => {
    await lock(tx, device)
    await reserve(tx, owner, id)
    const workspace = await tx.query(
      `SELECT revision FROM workspaces
      WHERE owner = $1 AND id = $2 FOR UPDATE`,
      [owner, id],
    )
    if (!workspace.rowCount) throw new HTTPException(404)
    const existing = await tx.query<{ digest: Buffer; mime: string; expires_at: Date | null }>(
      `
      SELECT digest, mime, expires_at FROM originals
      WHERE owner = $1 AND workspace = $2 AND id = $3 FOR UPDATE`,
      [owner, id, asset],
    )
    const prior = existing.rows[0]
    if (prior) {
      if (!prior.digest.equals(digest) || prior.mime !== mime) throw new HTTPException(409)
      if (prior.expires_at)
        await tx.query(
          `UPDATE originals SET expires_at = now() + interval '24 hours'
        WHERE owner = $1 AND workspace = $2 AND id = $3`,
          [owner, id, asset],
        )
      return
    }
    const { width, height } = await dimensions(content, mime)
    await tx.query(
      `INSERT INTO originals
      (owner, workspace, id, mime, width, height, bytes, digest, content)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [owner, id, asset, mime, width, height, content.length, digest, content],
    )
    await quota(tx, owner)
  })
}

async function publish(tx: PoolClient, owner: string, id: string, assets: SyncSnapshot['assets']) {
  const ids = assets.map((a) => a.id)
  const result = await tx.query<
    Pick<SyncSnapshot['assets'][number], 'id' | 'mime' | 'width' | 'height' | 'bytes'>
  >(
    `
    SELECT id, mime, width, height, bytes FROM originals
    WHERE owner = $1 AND workspace = $2 AND id = ANY($3::uuid[])
    AND (expires_at IS NULL OR expires_at > now()) FOR UPDATE`,
    [owner, id, ids],
  )
  const files = new Map(result.rows.map((file) => [file.id, file]))
  for (const asset of assets) {
    const file = files.get(asset.id)
    if (!file) throw new HTTPException(422)
    if (
      file.mime !== asset.mime ||
      file.bytes !== asset.bytes ||
      file.width !== asset.width ||
      file.height !== asset.height
    )
      throw new HTTPException(400)
  }
  await tx.query(
    `UPDATE originals SET expires_at = CASE WHEN expires_at IS NULL
    THEN now() + interval '24 hours' ELSE NULL END
    WHERE owner = $1 AND workspace = $2 AND (expires_at IS NULL) <> (id = ANY($3::uuid[]))`,
    [owner, id, ids],
  )
}

export async function push(db: Pool, device: Device, id: string, body: Push) {
  try {
    if (
      !uuid(body.operationId) ||
      !Number.isSafeInteger(body.baseRevision) ||
      body.baseRevision < 0 ||
      Object.keys(body).some((key) => !['operationId', 'baseRevision', 'snapshot'].includes(key))
    )
      throw new HTTPException(400)
    validateSnapshot(body.snapshot, id)
  } catch {
    throw new HTTPException(400)
  }
  const { owner } = device
  const { operationId, baseRevision, snapshot } = body
  const json = JSON.stringify(snapshot)
  const digest = createHash('sha256').update(json).digest()
  return transaction(db, async (tx) => {
    await lock(tx, device)
    const replay = await tx.query<{ workspace: string; revision: number; digest: Buffer }>(
      `
      SELECT workspace, revision, digest FROM operations WHERE owner = $1 AND id = $2`,
      [owner, operationId],
    )
    const revision = baseRevision + 1
    if (replay.rowCount) {
      const prior = replay.rows[0]
      if (prior.workspace !== id || prior.revision !== revision || !prior.digest.equals(digest))
        throw new HTTPException(400)
      return { revision }
    }
    if (!baseRevision) await reserve(tx, owner, id)
    const current = await tx.query<{ revision: number; captures: SyncSnapshot['captures'] | null }>(
      `
      SELECT revision, snapshot->'captures' AS captures FROM workspaces
      WHERE owner = $1 AND id = $2 FOR UPDATE`,
      [owner, id],
    )
    if (!current.rowCount) throw new HTTPException(404)
    if (current.rows[0].revision !== baseRevision) throw new HTTPException(409)
    const ledger = new Map(snapshot.captures.map((receipt) => [receipt.captureId, receipt]))
    for (const receipt of current.rows[0].captures ?? []) {
      const next = ledger.get(receipt.captureId)
      if (next?.itemId !== receipt.itemId || next.createdAt !== receipt.createdAt)
        throw new HTTPException(400)
    }
    await publish(tx, owner, id, snapshot.assets)
    const name = snapshot.graph.canvases[snapshot.rootCanvasId].name.slice(0, 200)
    await tx.query(
      `UPDATE workspaces SET revision = $3, snapshot = $4, bytes = $5,
      name = $6, updated_at = now() WHERE owner = $1 AND id = $2`,
      [owner, id, revision, json, Buffer.byteLength(json), name],
    )
    await tx.query(
      `INSERT INTO operations (owner, id, workspace, revision, digest)
      VALUES ($1,$2,$3,$4,$5)`,
      [owner, operationId, id, revision, digest],
    )
    await quota(tx, owner)
    return { revision }
  })
}
