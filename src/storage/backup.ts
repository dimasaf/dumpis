import { base, emptyGraph, uid, type Asset, type Graph, type Item } from '../domain/model'
import { assetIds } from '../domain/images'
import type { Draft, Repository } from './repository'
import { decodeAsset, decodeDraft, encodeAsset, encodeAssets } from './binaries'

export type Receipt = { captureId: string; itemId: string; createdAt: string }
export type Snapshot = {
  rootCanvasId: string
  lastCanvasId: string
  graph: Graph
  assets: Asset[]
  captures: Receipt[]
  draft?: Draft
}
const tables = Object.keys(emptyGraph()) as (keyof Graph)[]

// Read from one transaction, not the potentially stale scene in this tab.
export function snapshot(db: Repository, id: string): Promise<Snapshot> {
  return db.transaction('r', db.tables, async () => {
    const { ids, draft, ...data } = await readWorkspace(db, id)
    return { ...data, draft: decodeDraft(draft), assets: await readAssets(db, id, ids) }
  })
}

// Call inside the export or daily snapshot transaction. Keep draft binaries in storage format.
export async function readWorkspace(db: Repository, id: string, lastCanvasId?: string) {
  lastCanvasId ??= (await db.active(id)).lastCanvasId
  const { rootCanvasId, draft }: { rootCanvasId: string; draft?: Draft } = await db
    .table('workspaces')
    .get(id)
  const graph = emptyGraph(),
    ids = new Set<string>()
  for (const table of tables) {
    const rows: Item[] = await db.table(table).where('workspaceId').equals(id).toArray()
    const records: Record<string, Item> = graph[table]
    for (const row of rows) {
      if (table === 'canvases') row.table = 'canvases'
      records[row.id] = row
      if (row.table === 'nodes' || row.table === 'inbox')
        for (const key of assetIds(row.payload)) ids.add(key)
    }
  }
  // Stored views can outlive a group that was moved or dissolved in another tab.
  for (const canvas of Object.values(graph.canvases)) {
    if (canvas.focus && graph.groups[canvas.focus]?.canvasId !== canvas.id) {
      delete canvas.focus
      delete canvas.prior
    }
    if (canvas.active && graph.groups[canvas.active]?.canvasId !== canvas.id) delete canvas.active
  }
  const captures = await db.table<Receipt>('captures').where('workspaceId').equals(id).toArray()
  return {
    graph,
    rootCanvasId,
    lastCanvasId: graph.canvases[lastCanvasId]?.id ?? rootCanvasId,
    draft,
    ids: [...ids],
    captures,
  }
}

export async function readAssets(db: Repository, id: string, ids: string[]) {
  const assets = await db.table<Asset>('assets').bulkGet(ids.map((key) => [id, key]))
  return assets.map((asset) => {
    if (!asset) throw Error('A referenced image is missing. No backup was created.')
    return decodeAsset(asset)
  })
}

export async function activateBackup(db: Repository, current: string, data?: Snapshot) {
  const assets = data ? await encodeAssets(db, data.assets) : []
  const image = data?.draft?.image && (await encodeAsset(db, data.draft.image))
  return db.transaction('rw', db.tables, async () => {
    const prefs = await db.active(current)
    const workspaceId = data ? uid() : prefs.previousWorkspaceId
    if (!workspaceId) throw Error('There is no previous workspace.')
    if (data) {
      const { rootCanvasId, lastCanvasId, draft } = data
      await db.table('workspaces').add({
        ...base(workspaceId, workspaceId),
        rootCanvasId,
        lastCanvasId,
        schemaVersion: 1,
        draft: image ? { ...draft, image: { ...image, workspaceId } } : draft,
      })
      for (const table of tables) {
        const rows: Item[] = Object.values(data.graph[table])
        await db.table(table).bulkAdd(rows.map((row) => ({ ...row, workspaceId })))
      }
      await db
        .table('assets')
        .bulkAdd(assets.map((asset) => ({ ...asset, workspaceId, managed: true })))
      await db.table('captures').bulkAdd(data.captures.map((row) => ({ ...row, workspaceId })))
      await db.markChanged(workspaceId)
    }
    const next = await db.table('workspaces').get(workspaceId)
    await db.table('workspaces').update(current, { lastCanvasId: prefs.lastCanvasId })
    await db.table('settings').update('local', {
      activeWorkspaceId: workspaceId,
      previousWorkspaceId: current,
      lastCanvasId: next.lastCanvasId ?? next.rootCanvasId,
    })
  })
}
