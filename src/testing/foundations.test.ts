import 'fake-indexeddb/auto'
import { expect, it } from 'vitest'
import { fixture, counts, type Size } from './fixtures'
import { world, screen, zoomAt, Spatial } from '../geometry'
import { base, note, emptyGraph, color, palette, type Card, type Group } from '../domain/model'
import { apply, invert, add, replace, deletion } from '../domain/commands'
import { Repository, Conflict } from '../storage/repository'
import { Queue, type Status } from '../storage/queue'
import { FakeRenderer } from './fake'
import Dexie from 'dexie'
const card: Card = {
  ...base('w'),
  table: 'nodes',
  canvasId: 'canvas',
  width: 240,
  x: 100,
  y: 200,
  payload: note('Original'),
}
it.each([0.5, 1, 2])('round trips at %sx and keeps the pointer fixed', (zoom) => {
  const c = { tx: -239, ty: 122, zoom }
  const point = { x: 200, y: 419 }
  expect(screen(world(point, c), c)).toEqual(point)
  expect(screen(world(point, c), zoomAt(c, point, 2))).toEqual(point)
})
it('maintains spatial entries and command inverses', () => {
  const index = new Spatial()
  index.update(card)
  expect(index.query({ x: 300, y: 180, width: 100, height: 90 })).toEqual([card.id])
  index.update({ ...card, x: 800 })
  expect(index.query({ x: 300, y: 180, width: 100, height: 90 })).toEqual([])
  const initial = apply(emptyGraph(), [add(card)])
  const cmd = deletion(initial, new Set([card.id]))
  expect(apply(apply(initial, cmd), invert(cmd))).toEqual(initial)
})
it('propagates automatic and manual colors independently', () => {
  const g: Group = {
    ...base('w'),
    table: 'groups',
    canvasId: 'canvas',
    mainNodeId: card.id,
    palette: 1,
    order: 0,
    name: 'Music',
  }
  expect(palette[color(card, g)][0]).toBe('Slate Blue')
  expect(color({ ...card, colorOverride: 4 }, g)).toBe(4)
  expect(color({ ...card, id: 'detail' }, g)).toBe(0)
})
it.each(Object.keys(counts) as Size[])('reproducible %s stress plan', (size) => {
  const data = fixture(size)
  expect([data.notes.length, data.edges.length, data.images.length]).toEqual(counts[size])
  expect(data.images.filter((i) => i.embedded)).toHaveLength(data.images.length / 2)
  expect(fixture(size).edges[0]).toEqual(data.edges[0])
  expect(data.edges.every((e) => e.source !== e.target)).toBe(true)
})
it('migrates old records and initializes exactly one root', async () => {
  const name = crypto.randomUUID(),
    v1 = new Dexie(name)
  v1.version(1).stores({ nodes: '[workspaceId+id],workspaceId,canvasId,groupId' })
  await v1.table('nodes').add({ ...card, rev: undefined })
  v1.close()
  const db = new Repository(name)
  const { canvas } = await db.load()
  expect((await db.table('nodes').get(['w', card.id])).rev).toBe(1)
  expect((await db.load()).canvas.id).toBe(canvas.id)
  await db.delete()
})
it('rejects a stale revision and rolls back the entire transaction', async () => {
  const db = new Repository(crypto.randomUUID())
  const { canvas } = await db.load()
  const a = { ...card, workspaceId: canvas.workspaceId, canvasId: canvas.id }
  const b = { ...a, id: crypto.randomUUID() }
  await db.commit([add(a)])
  const other = new Repository(db.name)
  await other.load()
  await db.commit([replace(a, { ...a, x: 400 })])
  await expect(other.commit([add(b), replace(a, { ...a, x: 500 })])).rejects.toBeInstanceOf(
    Conflict,
  )
  const { graph } = await db.load()
  expect(graph.nodes[b.id]).toBeUndefined()
  expect(graph.nodes[a.id].x).toBe(400)
  other.close()
  await db.delete()
})
it('keeps a failed write for retry and only signals success after completion', async () => {
  const queue = new Queue(),
    log: Status[] = []
  queue.notify = (s) => log.push(s)
  let fail = true
  queue.enqueue(
    {
      write: async () => {
        if (fail) throw new DOMException('full', 'QuotaExceededError')
      },
    },
    100,
  )
  await queue.flush()
  expect(log).toEqual(['Saving…', 'Save failed'])
  expect(queue.jobs.length).toBe(1)
  fail = false
  queue.retry()
  await queue.flush()
  expect(log.at(-1)).toBe('Saved locally')
  expect(queue.jobs.length).toBe(0)
})
it('replays a drag through the fake renderer', () => {
  const adapter = new FakeRenderer()
  let graph = apply(emptyGraph(), [add(card)])
  adapter.mount({} as HTMLElement, (i) => {
    if (i.kind === 'drag' && i.phase === 'end')
      graph = apply(graph, [replace(card, { ...card, ...i.positions.get(card.id) })])
  })
  adapter.emit?.({ kind: 'drag', positions: new Map([[card.id, { x: 42, y: 32 }]]), phase: 'end' })
  expect(graph.nodes[card.id].x).toBe(42)
  adapter.dispose()
})
