import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Pool } from 'pg'
import sharp from 'sharp'
import { base, emptyGraph, uid } from '../src/domain/model'
import type { Account, Push, Workspace } from '../shared/sync'
import { createApp } from './app'
import { purge } from './database'
import { migrate } from './migrate'

const connectionString = process.env.DUMPIS_TEST_DATABASE_URL
if (!connectionString)
  throw Error('Set DUMPIS_TEST_DATABASE_URL to a disposable local PostgreSQL database.')
const url = new URL(connectionString)
if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.search)
  throw Error('Use a loopback test database URL without query parameters.')
const schema = `test_${uid().replaceAll('-', '')}`
const db = new Pool({ connectionString, options: `-c search_path=${schema}` })
const origin = 'https://localhost'
const mail = new Map<string, string>()
const app = createApp(db, {
  origin,
  secret: uid(),
  async send(to, _subject, link) {
    mail.set(to, link)
  },
})
const password = uid()
type Session = { cookie: string; 'X-Account-Id': string }
let alice: Session, bob: Session, png: Uint8Array<ArrayBuffer>

function send(path: string, method: string, data: unknown, headers: Record<string, string> = {}) {
  return app.request(origin + path, {
    method,
    headers: { origin, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(data),
  })
}

function get(path: string, headers: Session) {
  return app.request(origin + path, { headers })
}

function upload(path: string, headers: Session, bytes = png, type = 'image/png') {
  return app.request(origin + path, {
    method: 'PUT',
    headers: { ...headers, origin, 'Content-Type': type },
    body: bytes,
  })
}

function cookie(response: Response) {
  const token = response.headers.getSetCookie().find((entry) => entry.includes('session_token='))
  expect(token).toMatch(/HttpOnly/i)
  expect(token).toMatch(/Secure/i)
  return token!.split(';')[0]
}

async function register(email: string) {
  const signup = await send('/api/auth/sign-up/email', 'POST', { name: 'User', email, password })
  expect(signup.status).toBe(200)
  expect(signup.headers.get('cache-control')).toContain('no-store')
  const verified = await app.request(mail.get(email)!)
  const session = cookie(verified)
  const account = await app.request(`${origin}/api/account`, { headers: { cookie: session } })
  expect(account.status).toBe(200)
  const user = (await account.json()) as Account
  expect(user.email).toBe(email)
  return { cookie: session, 'X-Account-Id': user.id }
}

beforeAll(async () => {
  await db.query(`CREATE SCHEMA ${schema}`)
  await migrate(db)
  await migrate(db)
  alice = await register('alice@example.org')
  bob = await register('bob@example.org')
  png = new Uint8Array(
    await sharp({
      create: { width: 2, height: 1, channels: 3, background: 'red' },
    })
      .png()
      .toBuffer(),
  )
})

afterAll(async () => {
  try {
    await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`)
  } finally {
    await db.end()
  }
})

function fixture(assetId: string = uid()) {
  const id = uid(),
    root = uid(),
    item = uid()
  const graph = {
    ...emptyGraph(),
    canvases: {
      [root]: {
        ...base(id, root),
        table: 'canvases' as const,
        name: 'Private',
        parentPortalId: null,
      },
    },
  }
  graph.inbox[item] = {
    ...base(id, item),
    table: 'inbox',
    payload: { kind: 'image', assetId, ratio: 2, caption: 'Private photo' },
  }
  const batch: Push = {
    baseRevision: 0,
    operationId: uid(),
    snapshot: {
      graph,
      rootCanvasId: root,
      assets: [
        {
          ...base(id, assetId),
          mime: 'image/png',
          bytes: png.length,
          width: 2,
          height: 1,
          alt: '',
        },
      ],
      captures: [{ captureId: uid(), itemId: item, createdAt: graph.inbox[item].createdAt }],
    },
  }
  const path = `/api/workspaces/${id}`
  return { path, file: `${path}/files/${assetId}`, batch, id, assetId }
}

test('malformed route IDs fail before reading or writing PostgreSQL records', async () => {
  const { path, batch } = fixture()
  const invalid = '/api/workspaces/not-a-uuid'
  expect((await get(invalid, alice)).status).toBe(400)
  expect((await send(invalid, 'PUT', batch, alice)).status).toBe(400)
  for (const url of [`${invalid}/files/${uid()}`, `${path}/files/not-a-uuid`]) {
    expect((await get(url, alice)).status).toBe(400)
    expect((await upload(url, alice)).status).toBe(400)
  }
  expect(
    (await upload(`${path}/files/${uid()}`, alice, new Uint8Array(20 * 1024 * 1024 + 1))).status,
  ).toBe(413)
})

test('staging is private and immutable; interrupted publish and concurrent retries commit once', async () => {
  const { path, file, batch } = fixture()
  expect((await send(path, 'PUT', batch, alice)).status).toBe(422)
  expect((await upload(file, alice)).status).toBe(204)
  expect((await upload(file, alice)).status).toBe(204)
  expect((await upload(file, alice, png.slice(0, 10))).status).toBe(409)
  expect((await get(file, alice)).status).toBe(404)
  expect((await get(path, alice)).status).toBe(404)
  expect(await (await get('/api/workspaces', alice)).text()).not.toContain(path.split('/').pop()!)
  const retries = await Promise.all([
    send(path, 'PUT', batch, alice),
    send(path, 'PUT', batch, alice),
  ])
  for (const result of retries) expect(await result.json()).toEqual({ revision: 1 })
  expect((await get(`${path}?since=1`, alice)).status).toBe(204)
  const downloaded = await get(file, alice)
  expect(downloaded.headers.get('cache-control')).toBe('private, no-store')
  expect(new Uint8Array(await downloaded.arrayBuffer())).toEqual(png)
  const next = { ...batch, baseRevision: 1, operationId: uid() }
  const competitors = await Promise.all(
    [next, { ...next, operationId: uid() }].map((update) => send(path, 'PUT', update, alice)),
  )
  expect(competitors.map((r) => r.status).sort()).toEqual([200, 409])
  expect(await (await send(path, 'PUT', batch, alice)).json()).toEqual({ revision: 1 })
  const snapshot = (await (await get(`${path}?since=1`, alice)).json()) as Workspace
  expect(snapshot.revision).toBe(2)
  expect(snapshot.snapshot).toEqual(batch.snapshot)
})

test('session owner controls every read, revision, upload and nested original reference', async () => {
  const { path, file, batch, assetId } = fixture()
  expect((await upload(file, alice)).status).toBe(204)
  expect((await send(path, 'PUT', batch, alice)).status).toBe(200)
  for (const url of [path, `${path}?since=0`, file]) {
    expect((await get(url, bob)).status).toBe(404)
    expect((await get(url, { ...alice, cookie: bob.cookie })).status).toBe(401)
  }
  expect((await upload(file, bob)).status).toBe(404)
  expect((await send(path, 'PUT', { ...batch, baseRevision: 1 }, bob)).status).toBe(404)
  const own = fixture(assetId)
  expect((await send(own.path, 'PUT', own.batch, bob)).status).toBe(422)
  own.batch.snapshot.assets[0].workspaceId = batch.snapshot.assets[0].workspaceId
  expect((await send(own.path, 'PUT', own.batch, bob)).status).toBe(400)
  const listing = await (await get('/api/workspaces', bob)).text()
  expect(listing).not.toContain(path.split('/').pop()!)
  expect(listing).not.toContain(own.id)
  expect((await get(`${path}?since=1`, alice)).status).toBe(204)
})

test('failed validation rolls back the snapshot, capture ledger and originals together', async () => {
  const { path, file, batch } = fixture()
  expect((await upload(file, bob, png.slice(0, 30))).status).toBe(415)
  expect((await upload(file, bob, png, 'image/jpeg')).status).toBe(415)
  expect((await upload(file, bob)).status).toBe(204)
  expect((await send(path, 'PUT', batch, { ...bob, origin: 'https://other.example' })).status).toBe(
    403,
  )
  expect((await send(path, 'PUT', batch, bob)).status).toBe(200)
  const { snapshot } = batch
  const next = { baseRevision: 1, operationId: uid() }
  for (const invalid of [
    { ...snapshot, captures: [] },
    { ...snapshot, assets: [{ ...snapshot.assets[0], width: 1 }] },
    { ...snapshot, assets: [] },
    { ...snapshot, draft: { text: 'Not for sync' } },
    { ...snapshot, rootCanvasId: uid() },
  ])
    expect((await send(path, 'PUT', { ...next, snapshot: invalid }, bob)).status).toBe(400)
  expect((await get(`${path}?since=1`, bob)).status).toBe(204)
  expect((await get(file, bob)).status).toBe(200)
  snapshot.graph.inbox = {}
  snapshot.assets = []
  expect((await send(path, 'PUT', batch, bob)).status).toBe(400)
  expect((await send(path, 'PUT', { ...next, snapshot }, bob)).status).toBe(200)
  expect((await get(file, bob)).status).toBe(404)
  await db.query('UPDATE originals SET expires_at = now() WHERE expires_at IS NOT NULL')
  await purge(db)
  expect(
    (await db.query('SELECT id FROM originals WHERE owner = $1', [bob['X-Account-Id']])).rowCount,
  ).toBe(0)
  expect((await get('/api/unknown', bob)).status).toBe(404)
})

test('deletion requires a second sign-in and blocks all pending writes', async () => {
  const { path, file, batch } = fixture()
  const email = 'delete@example.org'
  const original = await register(email)
  const confirm = { confirmation: 'DELETE' }
  expect((await upload(file, original)).status).toBe(204)
  expect((await send('/api/account', 'DELETE', confirm, original)).status).toBe(403)
  const auth = await send(
    '/api/auth/sign-in/email',
    'POST',
    { email, password, callbackURL: `${origin}/?auth=done` },
    original,
  )
  expect(await auth.json()).not.toHaveProperty('token')
  const fresh = { ...original, cookie: cookie(auth) }
  expect((await send('/api/account', 'DELETE', {}, fresh)).status).toBe(400)
  expect((await send('/api/account', 'DELETE', confirm, fresh)).status).toBe(204)
  for (const session of [fresh, original]) {
    expect((await get('/api/account', session)).status).toBe(401)
    expect((await send(path, 'PUT', batch, session)).status).toBe(401)
  }
  const deleted = await db.query('SELECT id FROM originals WHERE owner = $1', [
    original['X-Account-Id'],
  ])
  expect(deleted.rowCount).toBe(0)
})
