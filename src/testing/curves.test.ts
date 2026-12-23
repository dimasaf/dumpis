import { expect, it } from 'vitest'
import { base, note, type Card, type Line } from '../domain/model'
import { Spatial } from '../geometry'
import { arrowPath, arrowSize, bend, CurveIndex } from '../geometry/curves'

function card(id: string, x: number, y: number): Card {
  return { ...base('w', id), table: 'nodes', canvasId: 'canvas', payload: note(), x, y, width: 200 }
}
const edge: Line = {
  ...base('w', 'edge'),
  table: 'edges',
  canvasId: 'canvas',
  sourceId: 'a',
  targetId: 'b',
  sourceSide: 'right',
  targetSide: 'left',
  direction: 'forward',
}
const view = { x: -20, y: -20, width: 40, height: 40 }

it('keeps a crossing with both endpoints offscreen but rejects an empty corner of its bounds', () => {
  const index = new CurveIndex()
  const nodes = { a: card('a', -1200, -100043), b: card('b', 1000, 99957) }
  index.sync(nodes, { edge }, new Spatial())
  expect(index.query(view)).toEqual([edge])
  expect(index.query({ ...view, x: 800 })).toEqual([])
})

it('finds a backward bend beyond both cards, not just the chord between them', () => {
  const index = new CurveIndex()
  const nodes = { a: card('a', -220, 100), b: card('b', 20, 100) }
  const backward: Line = { ...edge, sourceSide: 'top', targetSide: 'top' }
  index.sync(nodes, { edge: backward }, new Spatial())
  expect(index.query({ ...view, y: 34, height: 4 })).toEqual([backward])
  expect(index.query({ ...view, y: -80 })).toEqual([])
})

it('balances a tight staggered curve without overshooting between facing handles', () => {
  const a = { x: 100, y: 80 },
    d = { x: 112, y: 160 }
  const { b, c } = bend(a, d, 'right', 'left')
  expect(b).toEqual({ x: 106, y: 80 })
  expect(c).toEqual({ x: 106, y: 160 })
  expect(bend(d, a, 'left', 'right')).toMatchObject({ b: c, c: b })
})

it('shortens both arrowheads evenly so they fit on a short connection', () => {
  const size = arrowSize(10, true)
  expect(size * 2).toBeLessThan(10)
  const a = { x: 0, y: 0 },
    d = { x: 10, y: 0 }
  const { b, c } = bend(a, d, 'right', 'left')
  expect(arrowPath(a, b, c, d, size)).toBe('M3.2 1.6L0 0L3.2 -1.6')
  expect(arrowPath(d, c, b, a, size)).toBe('M6.8 -1.6L10 0L6.8 1.6')
})

it('centers the chevron over a steep approach even with a horizontal handle tangent', () => {
  const a = { x: 0, y: 0 },
    d = { x: 12, y: 132 }
  const { b, c, distance } = bend(a, d, 'right', 'left')
  const size = arrowSize(distance, false)
  const path = arrowPath(d, c, b, a, size)!
  const [lx, ly, x, y, rx, ry] = path.slice(1).split(/[L ]/).map(Number)
  expect([x, y]).toEqual([d.x, d.y])
  expect(Math.hypot(lx - x, ly - y)).toBeCloseTo(Math.hypot(rx - x, ry - y))
  const dx = x - (lx + rx) / 2,
    dy = y - (ly + ry) / 2
  expect(dy).toBeGreaterThan(dx * 2)
  expect(Math.hypot(dx, dy)).toBeCloseTo(size)
})

it('tracks movement, measured height, width and label changes without stale hits', () => {
  const index = new CurveIndex(),
    spatial = new Spatial()
  const a = card('a', -600, -43),
    b = card('b', 400, -43)
  const nodes = { a, b, c: card('c', -600, 1000), d: card('d', 400, 1000) }
  const other = { ...edge, id: 'other', sourceId: 'c', targetId: 'd' }
  const edges = { edge, other }
  index.sync(nodes, edges, spatial)
  expect(index.query(view)).toEqual([edge])
  index.sync({ ...nodes, a: { ...a, y: 600 } }, edges, spatial)
  expect(index.query(view)).toEqual([])
  index.sync(nodes, edges, spatial)
  expect(index.query(view)).toEqual([edge])
  spatial.heights.set('b', 1086)
  index.sync(nodes, edges, spatial)
  expect(index.query(view)).toEqual([])
  spatial.heights.delete('b')
  index.sync(nodes, edges, spatial)
  expect(index.query(view)).toEqual([edge])
  index.sync({ ...nodes, a: { ...a, width: 800 } }, edges, spatial)
  expect(index.query(view)).toEqual([])
  const labeled = { ...edge, label: 'Yes' }
  index.sync(nodes, edges, spatial)
  index.sync(nodes, { edge: labeled, other }, spatial)
  expect(index.query({ ...view, y: 1020 })).toEqual([other])
  expect(index.query(view)).toEqual([labeled])
})

it('drops dangling and deleted lines and restores them when their endpoints return', () => {
  const index = new CurveIndex(),
    spatial = new Spatial()
  const a = card('a', -600, -43),
    b = card('b', 400, -43)
  const edges = { edge }
  index.sync({ a, b }, edges, spatial)
  index.sync({ a }, edges, spatial)
  expect(index.query(view)).toEqual([])
  index.sync({ a, b }, edges, spatial)
  expect(index.query(view)).toEqual([edge])
  index.sync({ a, b }, {}, spatial)
  expect(index.query(view)).toEqual([])
})
