import { expect, it } from 'vitest'
import { reconcile } from '../../shared/reconcile'
import type { SyncSnapshot } from '../../shared/sync'
import { base, emptyGraph, note, uid, type Card } from '../domain/model'

const workspace = uid(),
  root = uid(),
  a = uid(),
  b = uid(),
  group = uid(),
  line = uid()
const receipt = { captureId: uid(), itemId: a, createdAt: '2026-12-01T00:00:00Z' }
const image = { ...base(workspace), bytes: 128, mime: 'image/png', width: 8, height: 8, alt: '' }

function card(id: string): Card {
  return {
    ...base(workspace, id),
    table: 'nodes',
    canvasId: root,
    x: 10,
    y: 20,
    width: 240,
    payload: note('Original'),
  }
}

function initial(): SyncSnapshot {
  const graph: SyncSnapshot['graph'] = emptyGraph()
  graph.canvases[root] = {
    ...base(workspace, root),
    table: 'canvases',
    name: 'All thoughts',
    parentPortalId: null,
  }
  graph.nodes[a] = { ...card(a), groupId: group }
  graph.nodes[b] = card(b)
  graph.groups[group] = {
    ...base(workspace, group),
    table: 'groups',
    canvasId: root,
    mainNodeId: a,
    palette: 1,
    name: 'Ideas',
    order: 0,
  }
  graph.edges[line] = {
    ...base(workspace, line),
    table: 'edges',
    canvasId: root,
    sourceId: a,
    targetId: b,
    sourceSide: 'right',
    targetSide: 'left',
    direction: 'forward',
  }
  return { rootCanvasId: root, graph, captures: [receipt], assets: [] }
}

function removeMain({ graph }: SyncSnapshot) {
  delete graph.nodes[a]
  delete graph.edges[line]
  graph.groups[group].mainNodeId = null
}

it('combines independent changes without mistaking local revisions or JSON key order for edits', () => {
  const before = initial(),
    local = structuredClone(before),
    remote = structuredClone(before)
  local.graph.nodes[a].payload = note('Here')
  local.graph.nodes[b].rev++
  const { payload, ...rest } = remote.graph.nodes[a]
  remote.graph.nodes[a] = { payload, ...rest, updatedAt: '2026-12-01T00:00:00Z' }
  remote.graph.nodes[b].payload = note('There')
  const result = reconcile(before, local, remote)!
  expect(result.conflict).toBe(false)
  expect(result.snapshot.graph.nodes).toEqual({
    [a]: local.graph.nodes[a],
    [b]: remote.graph.nodes[b],
  })
})

it('keeps the published main idea connected and the other rich text and image in an ungrouped copy', () => {
  const before = initial(),
    local = structuredClone(before),
    remote = structuredClone(before)
  local.assets = [image]
  const inline = { type: 'image', attrs: { src: image.id } }
  local.graph.nodes[a].payload = { kind: 'note', doc: { type: 'doc', content: [inline, inline] } }
  remote.graph.nodes[a].payload = note('Published')
  const result = reconcile(before, local, remote)!
  const { graph, assets } = result.snapshot
  const copy = Object.values(graph.nodes).find((node) => node.id !== a && node.id !== b)!
  expect(result.conflict).toBe(true)
  expect(graph.nodes[a]).toEqual(remote.graph.nodes[a])
  expect(graph.groups[group].mainNodeId).toBe(a)
  expect(graph.edges[line].sourceId).toBe(a)
  expect(copy.payload).toEqual(local.graph.nodes[a].payload)
  expect(copy.groupId).toBeUndefined()
  expect(assets).toEqual([image])
  expect(reconcile(before, local, remote)).toEqual(result)
})

it.each(['local', 'remote'])(
  'respects a %s deletion but saves a concurrent edit under a new ID',
  (side) => {
    const before = initial(),
      edited = structuredClone(before),
      deleted = structuredClone(before)
    removeMain(deleted)
    edited.graph.nodes[a].payload = note('Offline')
    const result =
      side === 'local' ? reconcile(before, deleted, edited) : reconcile(before, edited, deleted)
    const { graph, captures } = result!.snapshot
    expect(result!.conflict).toBe(true)
    expect(graph.nodes[a]).toBeUndefined()
    expect(graph.edges).toEqual({})
    expect(graph.groups[group].mainNodeId).toBeNull()
    expect(Object.values(graph.nodes).find((n) => n.id !== b)?.payload).toEqual(note('Offline'))
    expect(captures).toEqual([receipt])
  },
)

it('drops an untouched stale image, keeps its receipt, and merges a new capture', () => {
  const before = initial()
  before.graph.nodes[a].payload = { kind: 'image', assetId: image.id, ratio: 1, caption: '' }
  before.assets = [image]
  const local = structuredClone(before),
    remote = structuredClone(before)
  removeMain(remote)
  remote.assets = []
  const item = { ...base(workspace), table: 'inbox' as const, payload: note('New') }
  const added = { captureId: uid(), itemId: item.id, createdAt: item.createdAt }
  local.graph.inbox[item.id] = item
  local.captures.push(added)
  const { snapshot, conflict } = reconcile(before, local, remote)!
  expect(conflict).toBe(false)
  expect(snapshot.graph.nodes[a]).toBeUndefined()
  expect(snapshot.graph.inbox[item.id]).toEqual(item)
  expect(snapshot.assets).toEqual([])
  expect(snapshot.captures).toEqual([receipt, added])
})

it('requires a recovery workspace if independent portal moves would create a cycle', () => {
  const before = initial(),
    left = uid(),
    right = uid()
  for (const [id, childCanvasId] of [
    [a, left],
    [b, right],
  ]) {
    before.graph.nodes[id].payload = { kind: 'portal', childCanvasId, title: 'Branch' }
    before.graph.canvases[childCanvasId] = {
      ...before.graph.canvases[root],
      id: childCanvasId,
      parentPortalId: id,
    }
  }
  delete before.graph.edges[line]
  delete before.graph.groups[group]
  delete before.graph.nodes[a].groupId
  const local = structuredClone(before),
    remote = structuredClone(before)
  local.graph.nodes[a].canvasId = right
  remote.graph.nodes[b].canvasId = left
  expect(reconcile(before, local, remote)).toBeNull()
})
