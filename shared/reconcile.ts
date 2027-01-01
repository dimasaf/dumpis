import { assetIds } from '../src/domain/images'
import { emptyGraph, type Card, type Graph, type Inbox, type Line } from '../src/domain/model'
import { projection } from '../src/domain/portals'
import type { SyncSnapshot, SyncedAsset } from './sync'
import { validateSnapshot } from './validate'

// PostgreSQL can reorder keys; local revisions and save times aren't user edits.
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>
  for (const key in left)
    if (key !== 'rev' && key !== 'updatedAt' && !same(left[key], right[key])) return false
  for (const key in right) if (right[key] !== undefined && !(key in left)) return false
  return true
}

function* ids(left: object, right: object) {
  for (const id in left) yield id
  for (const id in right) if (!(id in left)) yield id
}

type Recovery = Card | Inbox | Line

// A replay of the same merge must produce the same UUID, without reusing a deleted ID.
function copyId(row: Recovery, reserved: Set<string>) {
  const prefix = row.id.slice(0, 14) + '8' + row.id.slice(15, 28)
  let serial = Date.parse(row.updatedAt) + parseInt(row.id.slice(-8), 16)
  let id: string
  do id = prefix + (serial++ >>> 0).toString(16).padStart(8, '0')
  while (reserved.has(id))
  reserved.add(id)
  return id
}

export function reconcile(
  base: SyncSnapshot,
  local: SyncSnapshot,
  remote: SyncSnapshot,
): { snapshot: SyncSnapshot; conflict: boolean } | null {
  const { rootCanvasId } = base
  if (local.rootCanvasId !== rootCanvasId || remote.rootCanvasId !== rootCanvasId) return null
  const graph: SyncSnapshot['graph'] = emptyGraph()
  const copies: Recovery[] = []
  for (const table of Object.keys(graph) as (keyof Graph)[]) {
    const rows: Record<string, (typeof graph)[keyof Graph][string]> = graph[table]
    const ours = local.graph[table],
      theirs = remote.graph[table]
    for (const id of ids(ours, theirs)) {
      const before = base.graph[table][id],
        left = ours[id],
        right = theirs[id]
      if (same(left, before) || same(left, right)) {
        if (right) rows[id] = right
      } else if (same(right, before)) {
        if (left) rows[id] = left
      } else {
        // Keep the published ID only if neither side deleted it.
        if (left && right) rows[id] = right
        const copy = left ?? right
        if (copy.table === 'groups' || copy.table === 'canvases') return null
        if (copy.table === 'nodes' && copy.payload.kind === 'portal') return null
        copies.push(copy)
      }
    }
  }

  const ledger = new Map<string, SyncSnapshot['captures'][number]>()
  const files = new Map<string, SyncedAsset>()
  const reserved = new Set<string>()
  for (const source of [base, local, remote]) {
    for (const receipt of source.captures) {
      const prior = ledger.get(receipt.captureId)
      if (prior && !same(prior, receipt)) return null
      ledger.set(receipt.captureId, receipt)
    }
    for (const asset of source.assets) {
      const prior = files.get(asset.id)
      if (prior && !same(prior, asset)) return null
      files.set(asset.id, asset)
    }
    if (copies.length) {
      for (const table of Object.values(source.graph)) for (const id in table) reserved.add(id)
      for (const asset of source.assets) reserved.add(asset.id)
      for (const receipt of source.captures) reserved.add(receipt.itemId)
    }
  }

  const { nodes, groups, edges, inbox, canvases } = graph
  const replacements = new Map<string, string>()
  for (const copy of copies) {
    const id = copyId(copy, reserved)
    if (copy.table === 'inbox') inbox[id] = { ...copy, id }
    else if (copy.table === 'edges') edges[id] = { ...copy, id }
    else {
      if (!nodes[copy.id]) replacements.set(copy.id, id)
      nodes[id] = {
        ...copy,
        id,
        groupId: undefined,
        canvasId: canvases[copy.canvasId] ? copy.canvasId : rootCanvasId,
        x: Math.min(Number.MAX_SAFE_INTEGER, copy.x + 48),
        y: Math.min(Number.MAX_SAFE_INTEGER, copy.y + 48),
      }
    }
  }

  let conflict = copies.length > 0
  for (const id in nodes) {
    const node = nodes[id]
    if (node.groupId && groups[node.groupId]?.canvasId !== node.canvasId) {
      nodes[id] = { ...node, groupId: undefined }
      conflict = true
    }
  }
  for (const id in groups) {
    const group = groups[id]
    if (group.mainNodeId && nodes[group.mainNodeId]?.groupId !== id) {
      groups[id] = { ...group, mainNodeId: null }
      conflict = true
    }
  }

  const assets: SyncedAsset[] = []
  for (const table of [nodes, inbox])
    for (const id in table)
      for (const key of assetIds(table[id].payload)) {
        const file = files.get(key)
        if (file) assets.push(file)
        files.delete(key)
      }
  const snapshot = { rootCanvasId, graph, assets, captures: [...ledger.values()] }
  try {
    for (const id in edges) {
      const edge = edges[id]
      const sourceId = replacements.get(edge.sourceId) ?? edge.sourceId
      const targetId = replacements.get(edge.targetId) ?? edge.targetId
      const source = nodes[sourceId],
        target = nodes[targetId]
      if (!source || !target) return null
      // Projection follows portal parent IDs only, never the device's canvas view.
      const { canvasId } = projection(graph as Graph, source, target)
      if (canvasId !== edge.canvasId || sourceId !== edge.sourceId || targetId !== edge.targetId)
        edges[id] = { ...edge, canvasId, sourceId, targetId }
    }
    validateSnapshot(snapshot, base.graph.canvases[rootCanvasId].workspaceId)
  } catch {
    // Incompatible hierarchies need a separate recovery workspace, not a partial graph.
    return null
  }
  return { snapshot, conflict }
}
