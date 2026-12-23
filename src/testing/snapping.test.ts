import { expect, it } from 'vitest'
import { base, note } from '../domain/model'
import { Spatial } from '../geometry'
import { createSnap } from '../geometry/snapping'

function scene() {
  const spatial = new Spatial()
  function add(id: string, x: number, y: number, width = 200, height = 100) {
    spatial.heights.set(id, height)
    spatial.update({
      ...base('w', id),
      table: 'nodes',
      canvasId: 'c',
      payload: note(),
      x,
      y,
      width,
    })
  }
  add('a', -300, -300)
  const snap = createSnap(spatial, (id) => id !== 'hidden')
  const move = (x: number, y: number, zoom = 1) => snap(new Map([['a', { x, y }]]), zoom)
  return { add, move, snap }
}

it.each([0.5, 1, 2])('aligns within six screen pixels at %sx', (zoom) => {
  const { add, move } = scene()
  add('target', 0, 0)
  const edge = 200 + 6 / zoom
  const result = move(edge, 40, zoom)
  expect(result.positions.get('a')).toEqual({ x: 200, y: 40 })
  expect(result.guides).toEqual([expect.objectContaining({ x1: 200, x2: 200 })])
  expect(move(edge + 0.01, 40, zoom).positions.get('a')?.x).toBe(edge + 0.01)
})

it('ignores hidden cards, the original selection and a drag with no movement', () => {
  const { add, move } = scene()
  add('hidden', -299, -299)
  expect(move(-298, -298).guides).toEqual([])
  add('target', -297, -297)
  expect(move(-300, -300).guides).toEqual([])
})

it('prefers edges to closer centers, and centers to closer equal spacing', () => {
  const { add, move } = scene()
  add('left', 0, 0)
  add('right', 480, 0)
  add('center', 215, 200, 260)
  expect(move(241, 20).positions.get('a')?.x).toBe(245)
  add('edge', 235, 400)
  expect(move(241, 20).positions.get('a')?.x).toBe(235)
})

it('translates a selection by its measured outer edges without changing the raw drag', () => {
  const { add, snap } = scene()
  add('b', 10, -180, 250, 160)
  add('target', 360, 180, 200, 100)
  const raw = new Map([
    ['a', { x: 4, y: -5 }],
    ['b', { x: 314, y: 115 }],
  ])
  const result = snap(raw, 1)
  expect(result.positions.get('a')).toEqual({ x: 0, y: 0 })
  expect(result.positions.get('b')).toEqual({ x: 310, y: 120 })
  expect(raw.get('b')).toEqual({ x: 314, y: 115 })
})

it('matches gaps between neighbors and extends the same spacing beyond them', () => {
  const { add, move } = scene()
  add('top', 0, 0)
  add('bottom', 0, 180)
  const result = move(30, 365)
  expect(result.positions.get('a')?.y).toBe(360)
  expect(result.guides).toEqual([
    expect.objectContaining({ y1: 100, y2: 180 }),
    expect.objectContaining({ y1: 280, y2: 360 }),
  ])
  add('bottom', 0, 280)
  expect(move(30, 145).positions.get('a')?.y).toBe(140)
  expect(move(230, 145).positions.get('a')?.y).toBe(145)
})
