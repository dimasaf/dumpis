import type { Push, SyncSnapshot, Workspace } from '../../shared/sync'
import { reconcile } from '../../shared/reconcile'
import { base, emptyGraph, uid, type Asset, type Canvas, type Graph } from '../domain/model'
import { origin } from '../geometry'
import { readAssets, readWorkspace, type Snapshot } from '../storage/backup'
import { encodeAsset, encodeAssets } from '../storage/binaries'
import type { Preferences, Repository } from '../storage/repository'

export type Checkpoint = { id: string; revision: number; base?: SyncSnapshot; flight?: Push }
const tables = Object.keys(emptyGraph()) as (keyof Graph)[]

// Never include draft bytes, previews, view state or capture storage keys in an upload.
export function published(data: Snapshot, id: string): SyncSnapshot {
  const graph: SyncSnapshot['graph'] = { ...data.graph, canvases: {} }
  for (const c of Object.values(data.graph.canvases)) {
    const { table, rev, createdAt, updatedAt, name, parentPortalId } = c
    graph.canvases[c.id] = {
      table,
      id: c.id,
      workspaceId: id,
      rev,
      createdAt,
      updatedAt,
      name,
      parentPortalId,
    }
  }
  if (data.graph.canvases[data.rootCanvasId].workspaceId !== id) {
    for (const table of tables) {
      if (table === 'canvases') continue
      const rows = Object.values(data.graph[table]).map((item) => [
        item.id,
        { ...item, workspaceId: id },
      ])
      graph[table] = Object.fromEntries(rows)
    }
  }
  return {
    graph,
    rootCanvasId: data.rootCanvasId,
    captures: data.captures.map(({ captureId, itemId, createdAt }) => ({
      captureId,
      itemId,
      createdAt,
    })),
    assets: data.assets.map(
      ({ bytes, mime, height, width, alt, rev, createdAt, updatedAt, id: key }) => ({
        id: key,
        workspaceId: id,
        bytes,
        mime,
        height,
        width,
        alt,
        rev,
        createdAt,
        updatedAt,
      }),
    ),
  }
}
async function current(db: Repository, id: string) {
  const { ids, ...data } = await readWorkspace(db, id, '')
  return { ...data, assets: await readAssets(db, id, ids) }
}

// Freeze the submitted payload until its receipt arrives. Later writes replace only the dirty ID.
export function preparePush(db: Repository, id: string) {
  return db.transaction('rw', db.tables, async () => {
    const pending = await db.table('pending').get(id)
    if (!pending) return
    const sync = db.table<Checkpoint>('sync')
    const state = (await sync.get(id)) ?? { id, revision: 0 }
    if (!state.flight) {
      const snapshot = published(await current(db, id), id)
      state.flight = { snapshot, baseRevision: state.revision, operationId: pending.operationId }
      await sync.put(state)
    }
    return { flight: state.flight, base: state.base }
  })
}
export function acknowledge(db: Repository, id: string, sent: Push, revision: number) {
  return db.transaction('rw', ['pending', 'sync'], async () => {
    const state: Checkpoint = await db.table('sync').get(id)
    if (state.flight?.operationId !== sent.operationId) throw Error('Sync state changed. Retry.')
    await db.table('sync').put({ id, revision, base: sent.snapshot })
    if ((await db.table('pending').get(id))?.operationId === sent.operationId)
      await db.table('pending').delete(id)
  })
}

export async function selectWorkspace(db: Repository, id: string) {
  await db.transaction('rw', ['settings', 'workspaces'], async () => {
    const prefs: Preferences | undefined = await db.table('settings').get('local')
    if (prefs?.activeWorkspaceId === id) return
    const row = await db.table('workspaces').get(id)
    if (!row) throw Error('Workspace unavailable on this device.')
    if (prefs)
      await db
        .table('workspaces')
        .update(prefs.activeWorkspaceId, { lastCanvasId: prefs.lastCanvasId })
    await db.table('settings').put({
      profile: 'local',
      sidebar: true,
      ...prefs,
      activeWorkspaceId: id,
      lastCanvasId: row.lastCanvasId ?? row.rootCanvasId,
      previousWorkspaceId: prefs?.activeWorkspaceId,
    })
  })
}

// Called inside the transaction that records the base revision and swaps the graph.
async function install(
  db: Repository,
  id: string,
  data: SyncSnapshot,
  views: Record<string, Canvas>,
) {
  const workspace = await db.table('workspaces').get(id)
  await db.table('workspaces').put({
    ...base(id, id),
    schemaVersion: 1,
    ...workspace,
    rootCanvasId: data.rootCanvasId,
  })
  for (const table of tables) {
    const store = db.table(table)
    const previous = new Map<string, number>()
    if (workspace) {
      const rows = store.where('workspaceId').equals(id)
      await rows.each((row) => {
        previous.set(row.id, row.rev)
      })
      await rows.delete()
    }
    const next = Object.values(data.graph[table]).map((row) => {
      const rev = (previous.get(row.id) ?? row.rev) + 1
      if (row.table !== 'canvases') return { ...row, workspaceId: id, rev }
      const view = views[row.id]
      const active =
        view?.active && data.graph.groups[view.active]?.canvasId === row.id
          ? view.active
          : undefined
      const focus =
        view?.focus && data.graph.groups[view.focus]?.canvasId === row.id ? view.focus : undefined
      return {
        ...row,
        workspaceId: id,
        rev,
        viewport: view?.viewport ?? origin,
        active,
        focus,
        prior: focus ? view.prior : undefined,
        loose: view?.loose,
      }
    })
    await store.bulkAdd(next)
  }
  await db.table('captures').bulkPut(data.captures.map((row) => ({ ...row, workspaceId: id })))
}

export async function saveImport(
  db: Repository,
  id: string,
  data: Snapshot,
  sent: Push,
  revision: number,
) {
  const files = await encodeAssets(db, data.assets)
  const photo = data.draft?.image && (await encodeAsset(db, data.draft.image))
  const local = published(data, id)
  await db.transaction('rw', db.tables, async () => {
    const profile = 'import:' + id
    const previous = await db.table('settings').get(profile)
    const existing = await db.table('sync').get(id)
    let next = local
    if (existing) {
      const account = published(await current(db, id), id)
      const merged = reconcile(previous?.snapshot ?? sent.snapshot, local, account)
      if (!merged)
        throw Error('This workspace changed on another device. Export a ZIP before switching.')
      next = merged.snapshot
      if (merged.conflict) await db.table('settings').put({ profile: 'conflict', id })
    }
    await install(db, id, next, data.graph.canvases)
    await db
      .table('assets')
      .bulkPut(files.map((file) => ({ ...file, workspaceId: id, managed: true })))
    await db.table('workspaces').update(id, {
      lastCanvasId: data.lastCanvasId,
      draft: photo ? { ...data.draft, image: { ...photo, workspaceId: id } } : data.draft,
    })
    if (!existing) await db.table('sync').put({ id, revision, base: sent.snapshot })
    // The guest may have continued editing after an interrupted transfer.
    if (JSON.stringify(local) !== JSON.stringify(previous?.snapshot ?? sent.snapshot)) {
      await db.table('settings').put({ profile, snapshot: local })
      await db.markChanged(id)
    }
  })
}

export async function applyRemote(db: Repository, remote: Workspace, files: Asset[]) {
  const { id, revision, snapshot } = remote
  const encoded = await encodeAssets(db, files)
  return db.transaction('rw', db.tables, async () => {
    const prior: Checkpoint | undefined = await db.table('sync').get(id)
    if (prior && prior.revision >= revision) return false
    const pending = await db.table('pending').get(id)
    const local = pending && (await current(db, id))
    let next = snapshot
    let conflict = false
    if (local) {
      if (!prior?.base) throw Error('Cannot match this workspace to the server copy.')
      const ours = published(local, id)
      const merged = reconcile(prior.base, ours, snapshot)
      if (merged) {
        next = merged.snapshot
        conflict = merged.conflict
        await db.markChanged(id)
      } else {
        // An incompatible hierarchy cannot be merged without stranding records.
        const recovery = uid()
        await install(db, recovery, ours, local.graph.canvases)
        for (const file of ours.assets) {
          const stored = await db.table('assets').get([id, file.id])
          await db.table('assets').add({ ...stored, workspaceId: recovery })
        }
        await db.markChanged(recovery)
        await db.table('pending').delete(id)
        conflict = true
      }
    }
    const views: Record<string, Canvas> = local?.graph.canvases ?? {}
    if (!local)
      await db
        .table<Canvas>('canvases')
        .where('workspaceId')
        .equals(id)
        .each((row) => {
          views[row.id] = row
        })
    await db.table('assets').bulkPut(encoded.map((asset) => ({ ...asset, managed: true })))
    await install(db, id, next, views)
    await db.table('sync').put({ id, revision, base: snapshot })
    if (conflict) await db.table('settings').put({ profile: 'conflict', id })
    return true
  })
}
