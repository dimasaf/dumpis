import { expect, test } from 'vitest'
import { CameraTrail } from '../state/cameraTrail'
import { detailAt } from '../renderers/detail'

test('a wheel burst is one destination and a new gesture discards the forward path', () => {
  const trail = new CameraTrail(),
    a = { tx: 0, ty: 0, zoom: 1 },
    b = { ...a, zoom: 1.1 },
    c = { ...a, zoom: 1.2 }
  trail.record(a, b, 0)
  trail.record(b, c, 100)
  expect(trail.step(c, false)).toEqual(a)
  expect(trail.step(a, true)).toEqual(c)
  expect(trail.step(c, false)).toEqual(a)
  trail.record(a, b, 130)
  expect(trail.step(b, true)).toBeUndefined()
  expect(trail.step(b, false)).toEqual(a)
})

test('zoom threshold jitter retains detail without crossing the aggregate cutoff', () => {
  expect(detailAt(0.99, 'full')).toBe('full')
  expect(detailAt(0.95, 'full')).toBe('summary')
  expect(detailAt(0.99, 'summary')).toBe('summary')
  expect(detailAt(0.599, 'summary')).toBe('summary')
  expect(detailAt(0.28, 'title')).toBe('block')
  expect(detailAt(0.099, 'block')).toBe('groups')
})
