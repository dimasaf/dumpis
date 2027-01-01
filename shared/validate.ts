import { assetIds } from '../src/domain/images'
import { uuid, validateGraph } from '../src/storage/validate'
import type { SyncSnapshot } from './sync'

function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid workspace snapshot.')
}

function fields(row: object, keys: string[]) {
  check(row && typeof row === 'object' && !Array.isArray(row))
  for (const key in row) check(keys.includes(key))
}

function timestamp(value: string) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}

const assetFields = [
  'id',
  'workspaceId',
  'rev',
  'createdAt',
  'updatedAt',
  'mime',
  'bytes',
  'width',
  'height',
  'alt',
]
const mimeTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']
const viewport = { tx: 0, ty: 0, zoom: 1 }

export function validateSnapshot(snapshot: SyncSnapshot, workspaceId: string) {
  fields(snapshot, ['rootCanvasId', 'graph', 'captures', 'assets'])
  const { graph, assets, captures, rootCanvasId } = snapshot
  check(uuid(workspaceId) && Array.isArray(assets) && Array.isArray(captures))
  const ids = new Set<string>()
  for (const a of assets) {
    fields(a, assetFields)
    check(
      uuid(a.id) &&
        !ids.has(a.id) &&
        a.workspaceId === workspaceId &&
        Number.isSafeInteger(a.rev) &&
        a.rev >= 0 &&
        timestamp(a.createdAt) &&
        timestamp(a.updatedAt) &&
        typeof a.alt === 'string' &&
        mimeTypes.includes(a.mime) &&
        Number.isSafeInteger(a.bytes) &&
        a.bytes > 0 &&
        Number.isSafeInteger(a.width) &&
        a.width > 0 &&
        Number.isSafeInteger(a.height) &&
        a.height > 0 &&
        a.width * a.height <= 60000000,
    )
    ids.add(a.id)
  }
  const ledger = new Set<string>()
  for (const row of captures) {
    fields(row, ['captureId', 'itemId', 'createdAt'])
    // Receipts survive deletion of the captured item.
    check(
      uuid(row.captureId) &&
        uuid(row.itemId) &&
        timestamp(row.createdAt) &&
        !ledger.has(row.captureId),
    )
    ledger.add(row.captureId)
  }

  // Validate against the ZIP graph invariants without ever accepting a device's view state.
  const canvases: Record<string, unknown> = Object.create(null)
  for (const [id, canvas] of Object.entries(graph.canvases)) {
    for (const key of ['viewport', 'focus', 'active', 'prior', 'loose']) check(!(key in canvas))
    canvases[id] = { ...canvas, viewport }
  }
  const complete = { ...graph, canvases }
  validateGraph(complete, rootCanvasId, ids)
  for (const table of Object.values(graph)) {
    for (const id in table) {
      const item = table[id]
      check(item.workspaceId === workspaceId)
      if ('payload' in item) for (const asset of assetIds(item.payload)) ids.delete(asset)
    }
  }
  check(ids.size === 0)
}
