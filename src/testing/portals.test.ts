import 'fake-indexeddb/auto'
import { expect, it } from 'vitest'
import {
  base,
  emptyGraph,
  note,
  type Canvas,
  type Card,
  type Group,
  type Line,
} from '../domain/model'
import { add, apply, invert } from '../domain/commands'
import { canvasPath, canvasScene, pack, unpack } from '../domain/portals'
import { Repository, Conflict } from '../storage/repository'
import { origin } from '../geometry'

const root: Canvas = {
  ...base('w', 'root'),
  table: 'canvases',
  parentPortalId: null,
  name: 'All thoughts',
  viewport: origin,
}
const a: Card = {
  ...base('w', 'a'),
  table: 'nodes',
  canvasId: root.id,
  x: 40,
  y: 200,
  width: 240,
  payload: note('main'),
  groupId: 'g',
  colorOverride: 3,
}
const b: Card = { ...a, id: 'b', x: 300, payload: note('detail') }
const c: Card = { ...a, id: 'c', x: 600, groupId: undefined }
const g: Group = {
  ...base('w', 'g'),
  table: 'groups',
  canvasId: root.id,
  name: 'Music',
  palette: 1,
  order: 0,
  mainNodeId: 'a',
}
const ab: Line = {
  ...base('w', 'ab'),
  table: 'edges',
  canvasId: root.id,
  sourceId: 'a',
  targetId: 'b',
  sourceSide: 'right',
  targetSide: 'left',
  direction: 'both',
}
const ac: Line = { ...ab, id: 'ac', targetId: 'c', label: 'outside' }
const p: Card = { ...c, id: 'p', payload: { kind: 'portal', title: 'Radio', childCanvasId: 'one' } }
const one: Canvas = { ...root, id: 'one', name: 'Radio', parentPortalId: p.id }
const graph = apply(emptyGraph(), [root, a, b, c, g, ab, ac].map(add))

it('preserves real endpoints and full groups through two levels, reparenting and unpack', () => {
  const outer = pack(graph, [a, b], p, one)
  const first = apply(graph, outer)
  expect(first.groups.g).toMatchObject({ mainNodeId: 'a', canvasId: 'one' })
  expect(first.edges.ab.canvasId).toBe('one')
  expect(first.edges.ac).toEqual(ac)
  expect(canvasScene(first, 'root').edges.ac.sourceId).toBe('p')
  const q: Card = {
    ...p,
    id: 'q',
    canvasId: 'one',
    payload: { kind: 'portal', childCanvasId: 'two', title: 'Volume' },
  }
  const two: Canvas = { ...root, id: 'two', parentPortalId: 'q' }
  const inner = pack(first, [first.nodes.a], q, two)
  const nested = apply(first, inner)
  expect(canvasPath(nested, 'two').map((c) => c.id)).toEqual(['root', 'one', 'two'])
  expect(nested.nodes.a.groupId).toBeUndefined()
  expect(nested.groups.g.mainNodeId).toBe('q')
  expect(canvasScene(nested, 'one').edges.ab.sourceId).toBe('q')
  expect(canvasScene(nested, 'root').edges.ac.sourceId).toBe('p')
  expect(nested.edges.ac.sourceId).toBe('a')
  const lifted = apply(nested, unpack(nested, nested.nodes.p))
  expect(canvasPath(lifted, 'two').map((c) => c.id)).toEqual(['root', 'two'])
  expect(lifted.edges.ab.canvasId).toBe('root')
  expect(canvasScene(lifted, 'root').edges.ac.sourceId).toBe('q')
  const flat = apply(lifted, unpack(lifted, lifted.nodes.q))
  expect(flat.nodes.a).toEqual(a)
  expect(flat.groups.g.mainNodeId).toBe('a')
  expect(flat.edges).toEqual(graph.edges)
  expect(apply(apply(nested, invert(inner)), invert(outer))).toEqual(graph)
})
it('does not assign a mixed selection to one group or sever links made to the portal itself', () => {
  const packed = apply(graph, pack(graph, [a, c], p, one))
  expect(packed.nodes.p.groupId).toBeUndefined()
  expect(packed.groups.g.mainNodeId).toBeNull()
  const edge = { ...ab, id: 'direct', sourceId: 'p' }
  const linked = apply(packed, [add(edge)])
  const cmd = unpack(linked, linked.nodes.p)
  const flat = apply(linked, cmd)
  expect(flat.nodes.p.payload).toEqual({ kind: 'text', value: 'Radio' })
  expect(flat.edges.direct).toEqual(edge)
  expect(apply(flat, invert(cmd))).toEqual(linked)
})
it('rejects cycles, orphan canvases and moving an ancestor into its existing child', () => {
  const packed = apply(graph, pack(graph, [a], p, one))
  const cycle = apply(packed, [add({ ...p, canvasId: one.id })])
  expect(() => canvasPath(cycle, 'one')).toThrow(/hierarchy/)
  expect(() => canvasPath(graph, 'unknown')).toThrow()
  expect(() => pack(packed, [packed.nodes.p], p, one)).toThrow()
})
it('rejects unpack if another tab has added content, rolling the whole move back', async () => {
  const db = new Repository(crypto.randomUUID()),
    peer = new Repository(db.name)
  try {
    const { canvas } = await db.load()
    const { workspaceId } = canvas
    const card = { ...c, workspaceId, canvasId: canvas.id }
    await db.commit([add(card)])
    const { graph } = await db.load()
    const cmd = pack(
      graph,
      [graph.nodes.c],
      { ...p, workspaceId, canvasId: canvas.id },
      { ...one, workspaceId },
    )
    await db.commit(cmd)
    const moved = apply(graph, cmd)
    await peer.load()
    await peer.commit([add({ ...card, id: 'late', canvasId: 'one' })])
    await expect(db.commit(unpack(moved, moved.nodes.p))).rejects.toBeInstanceOf(Conflict)
    const stored = (await db.load()).graph
    expect(stored.nodes.c.canvasId).toBe('one')
    expect(stored.nodes.late.canvasId).toBe('one')
    expect(stored.canvases.one.parentPortalId).toBe('p')
  } finally {
    peer.close()
    await db.delete()
  }
})
