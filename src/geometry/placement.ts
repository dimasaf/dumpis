import type { Card, Point } from '../domain/model'
import { bounds, type Spatial } from './index'

// Start just outside the right edge, then walk expanding square rings.
export function vacant(card: Card, index: Spatial, members: Card[]): Point {
  const group = members.length ? bounds(members.map((c) => index.box(c))) : undefined
  const { width, height } = index.box(card)
  const start = group ? { x: group.x + group.width + 24, y: group.y } : card
  let i = 0,
    j = 0,
    dx = 1,
    dy = 0
  for (;;) {
    const x = start.x + i * (width + 24),
      y = start.y + j * (height + 24)
    // RBush considers touching edges an intersection. Allow exactly 24 px.
    if (
      !index.tree.collides({
        minX: x - 23.999,
        minY: y - 23.999,
        maxX: x + width + 23.999,
        maxY: y + height + 23.999,
      })
    )
      return { x, y }
    i += dx
    j += dy
    if (i === j || (i < 0 && i === -j) || (i > 0 && i === 1 - j)) [dx, dy] = [-dy, dx]
  }
}
