import RBush, { type BBox } from 'rbush'
import type { Box, Graph, Line, Point, Side } from '../domain/model'
import type { Spatial } from './index'

type Curve = BBox & { line: Line; a: Point; b: Point; c: Point; d: Point }
const normal: Record<Side, Point> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
}

function anchor(box: Box, side: Side, prev?: Point) {
  const n = normal[side]
  const x = box.x + ((1 + n.x) * box.width) / 2
  const y = box.y + ((1 + n.y) * box.height) / 2
  return prev && prev.x === x && prev.y === y ? prev : { x, y }
}

export function bend(a: Point, d: Point, sourceSide: Side, targetSide: Side) {
  const s = normal[sourceSide],
    t = normal[targetSide]
  const dx = d.x - a.x,
    dy = d.y - a.y
  const distance = Math.hypot(dx, dy)
  let reach = Math.min(distance / 2, Math.max(4, Math.min(96, distance * 0.36)))
  // Facing handles on staggered cards must not bend backward across the gap.
  if (s.x === -t.x && s.y === -t.y)
    reach = Math.min(reach, Math.max(4, Math.abs(dx * s.x + dy * s.y) / 2))
  const b = { x: a.x + s.x * reach, y: a.y + s.y * reach }
  const c = { x: d.x + t.x * reach, y: d.y + t.y * reach }
  return { b, c, distance }
}

export function curvePath(a: Point, b: Point, c: Point, d: Point) {
  return `M${a.x} ${a.y}C${b.x} ${b.y} ${c.x} ${c.y} ${d.x} ${d.y}`
}

export function arrowSize(distance: number, twoWay: boolean) {
  return Math.min(5.5, distance * (twoWay ? 0.32 : 0.48))
}

export function arrowPath(tip: Point, near: Point, far: Point, origin: Point, size: number) {
  const { x, y } = tip
  // Bisect the visible shaft across the head's own length, not the tangent at a single point.
  let lo = 0
  let hi = 0.375
  let dx = 0
  let dy = 0
  const limit = size * size
  for (let i = 0; i < 7; i++) {
    const t = (lo + hi) / 2
    const u = 1 - t
    const n = 3 * u * u * t
    const f = 3 * u * t * t
    const o = t * t * t
    dx = n * (near.x - x) + f * (far.x - x) + o * (origin.x - x)
    dy = n * (near.y - y) + f * (far.y - y) + o * (origin.y - y)
    if (dx * dx + dy * dy < limit) lo = t
    else hi = t
  }
  const length = Math.hypot(dx, dy)
  if (!length) return undefined
  dx = (dx / length) * size
  dy = (dy / length) * size
  return `M${x + dx - dy / 2} ${y + dy + dx / 2}L${x} ${y}L${x + dx + dy / 2} ${y + dy - dx / 2}`
}

export function project(line: Line, source: Box, target: Box, prev?: Curve): Curve {
  const a = anchor(source, line.sourceSide, prev?.a)
  const d = anchor(target, line.targetSide, prev?.d)
  if (
    prev &&
    prev.a === a &&
    prev.d === d &&
    prev.line.sourceSide === line.sourceSide &&
    prev.line.targetSide === line.targetSide
  ) {
    prev.line = line
    return prev
  }
  const { b, c } = bend(a, d, line.sourceSide, line.targetSide)
  return {
    line,
    a,
    b,
    c,
    d,
    minX: Math.min(a.x, b.x, c.x, d.x),
    minY: Math.min(a.y, b.y, c.y, d.y),
    maxX: Math.max(a.x, b.x, c.x, d.x),
    maxY: Math.max(a.y, b.y, c.y, d.y),
  }
}

// Each half lies inside its control hull. Prune disjoint halves, never a possible crossing.
function crosses(
  box: BBox,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
  depth: number,
): boolean {
  const { minX, minY, maxX, maxY } = box
  if (
    Math.max(ax, bx, cx, dx) < minX ||
    Math.min(ax, bx, cx, dx) > maxX ||
    Math.max(ay, by, cy, dy) < minY ||
    Math.min(ay, by, cy, dy) > maxY
  )
    return false
  if (
    !depth ||
    (ax >= minX && ax <= maxX && ay >= minY && ay <= maxY) ||
    (dx >= minX && dx <= maxX && dy >= minY && dy <= maxY)
  )
    return true

  // de Casteljau at t = 1/2, without allocating temporary points during a pan.
  const abX = (ax + bx) / 2,
    abY = (ay + by) / 2
  const bcX = (bx + cx) / 2,
    bcY = (by + cy) / 2
  const cdX = (cx + dx) / 2,
    cdY = (cy + dy) / 2
  const leftX = (abX + bcX) / 2,
    leftY = (abY + bcY) / 2
  const rightX = (bcX + cdX) / 2,
    rightY = (bcY + cdY) / 2
  const x = (leftX + rightX) / 2,
    y = (leftY + rightY) / 2
  return (
    crosses(box, ax, ay, abX, abY, leftX, leftY, x, y, depth - 1) ||
    crosses(box, x, y, rightX, rightY, cdX, cdY, dx, dy, depth - 1)
  )
}

export class CurveIndex {
  private tree = new RBush<Curve>()
  private entries = new Map<string, Curve>()

  sync(nodes: Graph['nodes'], edges: Graph['edges'], spatial: Spatial): void {
    const added: Curve[] = [],
      removed: Curve[] = []
    let valid = 0
    for (const id in edges) {
      const line = edges[id]
      const source = nodes[line.sourceId],
        target = nodes[line.targetId]
      if (!source || !target) continue
      valid++
      const prev = this.entries.get(id)
      const next = project(line, spatial.box(source), spatial.box(target), prev)
      if (next === prev) continue
      if (prev) removed.push(prev)
      added.push(next)
      this.entries.set(id, next)
    }
    if (valid !== this.entries.size) {
      for (const [id, entry] of this.entries) {
        const line = edges[id]
        if (line && nodes[line.sourceId] && nodes[line.targetId]) continue
        this.entries.delete(id)
        removed.push(entry)
      }
    }
    // Bulk replacement avoids thousands of searches through overlapping old bounds.
    if (removed.length > this.entries.size / 2) {
      this.tree.clear().load([...this.entries.values()])
    } else {
      for (const entry of removed) this.tree.remove(entry)
      if (added.length) this.tree.load(added)
    }
  }

  query(box: Box): Line[] {
    // Leave room for measured handle offsets and the visible arrowhead.
    const margin = 28
    const bounds = {
      minX: box.x - margin,
      minY: box.y - margin,
      maxX: box.x + box.width + margin,
      maxY: box.y + box.height + margin,
    }
    const lines: Line[] = []
    for (const { a, b, c, d, line } of this.tree.search(bounds)) {
      if (crosses(bounds, a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y, 18)) lines.push(line)
    }
    return lines
  }
}
