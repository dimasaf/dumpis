import type { Push, SyncSnapshot, Workspace, WorkspaceInfo } from '../../shared/sync'
import { validateSnapshot } from '../../shared/validate'
import { uid, type Asset } from '../domain/model'
import { snapshot } from '../storage/backup'
import type { Repository } from '../storage/repository'
import type { Transfer } from '../storage/profile'
import { derive } from '../workers/image'
import {
  acknowledge,
  applyRemote,
  preparePush,
  published,
  saveImport,
  type Checkpoint,
} from './cache'

export class SessionExpired extends Error {}
class Rejected extends Error {
  constructor(readonly status: number) {
    super(
      status === 413
        ? 'Storage or upload limit reached. Export a ZIP before reducing the workspace.'
        : status === 422
          ? 'An original image could not be saved. Retry to upload it again.'
          : 'The server could not save or retrieve this workspace. Retry or export a ZIP.',
    )
  }
}

export class Sync {
  changed = new Set<string>()
  constructor(
    private db: Repository,
    private owner: string,
    private signal: AbortSignal,
  ) {}

  private async request(path: string, body?: Blob | Push) {
    const headers = new Headers({ 'X-Account-Id': this.owner })
    if (body) headers.set('Content-Type', body instanceof Blob ? body.type : 'application/json')
    const response = await fetch('/api/workspaces' + path, {
      method: body ? 'PUT' : 'GET',
      headers,
      cache: 'no-store',
      redirect: 'error',
      body: body instanceof Blob ? body : JSON.stringify(body),
      signal: this.signal,
    })
    if (response.status === 401 || response.status === 403)
      throw new SessionExpired('Sign in again with the same account to resume sync.')
    if (response.status === 409 && body instanceof Blob)
      throw Error('This image conflicts with another original. Export a ZIP to keep your copy.')
    if (!response.ok) throw new Rejected(response.status)
    return response
  }
  async list(): Promise<WorkspaceInfo[]> {
    return (await this.request('')).json()
  }
  async pull(id: string) {
    const { db } = this
    const state: Checkpoint | undefined = await db.table('sync').get(id)
    const response = await this.request(`/${id}` + (state ? `?since=${state.revision}` : ''))
    if (response.status === 204) return false
    const remote: Workspace = await response.json()
    if (remote.id !== id || !Number.isSafeInteger(remote.revision) || remote.revision <= 0)
      throw Error('Invalid workspace response. No local changes were replaced.')
    validateSnapshot(remote.snapshot, id)
    const missing = remote.snapshot.assets
    const files: Asset[] = []
    if (missing.length) {
      const keys = await db.table('assets').where('workspaceId').equals(id).primaryKeys()
      const available = new Set(keys.map((key) => (key as string[])[1]))
      for (const meta of missing) {
        if (available.has(meta.id)) continue
        const original = await (await this.request(`/${id}/files/${meta.id}`)).blob()
        if (original.type !== meta.mime || original.size !== meta.bytes)
          throw Error('Original image unavailable. Retry to download this workspace.')
        const image = await derive(original)
        if (image.width !== meta.width || image.height !== meta.height)
          throw Error('Image dimensions changed. The previous workspace is still available.')
        files.push({ ...meta, original, ...image })
      }
    }
    this.signal.throwIfAborted()
    const changed = await applyRemote(db, remote, files)
    if (changed) this.changed.add(id)
    return changed
  }
  private async send(
    id: string,
    flight: Push,
    source: Repository,
    sourceId: string,
    base?: SyncSnapshot,
  ) {
    const known = new Set(base?.assets.map((file) => file.id))
    for (const file of flight.snapshot.assets) {
      if (known.has(file.id)) continue
      const data = await source.readAsset(sourceId, file.id)
      if (!data) throw Error('Original image unavailable. Your changes are still on this device.')
      await this.request(`/${id}/files/${file.id}`, data.original)
    }
    const { revision } = await (await this.request(`/${id}`, flight)).json()
    if (!Number.isSafeInteger(revision) || revision <= flight.baseRevision)
      throw Error('Workspace save was not acknowledged. Retry to check it.')
    return revision as number
  }
  async push(id: string) {
    const { db } = this
    const next = await preparePush(db, id)
    if (!next) return
    const { flight, base } = next
    try {
      const revision = await this.send(id, flight, db, id, base)
      await acknowledge(db, id, flight, revision)
    } catch (error) {
      if (!(error instanceof Rejected)) throw error
      if (error.status === 409 && base && (await this.pull(id))) return
      // A rejected operation wasn't applied. Let a corrected edit replace it on retry.
      if ([400, 413, 422].includes(error.status))
        await db.table('sync').update(id, { flight: undefined })
      throw error
    }
  }
  async flush() {
    for (;;) {
      const ids = await this.db
        .table<{ id: string }, string>('pending')
        .toCollection()
        .primaryKeys()
      if (!ids.length) return
      for (const id of ids) await this.push(id)
    }
  }
  async import(sourceDB: Repository, ticket: Transfer) {
    const { source, target, owner } = ticket
    if (owner.id !== this.owner)
      throw new SessionExpired('Sign in to the original account to retry.')
    const profile = 'transfer:' + target
    const data = await snapshot(sourceDB, source)
    const settings = sourceDB.table('settings')
    let flight: Push | undefined = (await settings.get(profile))?.flight
    if (!flight) {
      flight = { baseRevision: 0, snapshot: published(data, target), operationId: uid() }
      await settings.put({ profile, flight })
    }
    let revision: number
    try {
      revision = await this.send(target, flight, sourceDB, source)
    } catch (error) {
      if (error instanceof Rejected && [400, 413, 422].includes(error.status))
        await settings.delete(profile)
      throw error
    }
    this.signal.throwIfAborted()
    await saveImport(this.db, target, data, flight, revision)
    while (await this.db.table('pending').get(target)) await this.push(target)
    await this.db.table('settings').delete('import:' + target)
  }
}
