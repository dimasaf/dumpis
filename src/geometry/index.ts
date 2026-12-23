import RBush from 'rbush'
import type { Box, Camera, Card, Point } from '../domain/model'
export const origin = { tx: 0, ty: 0, zoom: 1 }
export const world = (p: Point, c: Camera): Point => ({
  x: (p.x - c.tx) / c.zoom,
  y: (p.y - c.ty) / c.zoom,
})
export const screen = (p: Point, c: Camera): Point => ({
  x: p.x * c.zoom + c.tx,
  y: p.y * c.zoom + c.ty,
})
export function zoomAt(c: Camera, p: Point, zoom: number) {
  const w = world(p, c)
  return { tx: p.x - w.x * zoom, ty: p.y - w.y * zoom, zoom }
}
export function bounds(boxes: Box[]): Box {
  let x = Infinity,
    y = Infinity,
    r = -Infinity,
    b = -Infinity
  for (const box of boxes) {
    x = Math.min(x, box.x)
    y = Math.min(y, box.y)
    r = Math.max(r, box.x + box.width)
    b = Math.max(b, box.y + box.height)
  }
  return { x, y, width: r - x, height: b - y }
}
export function fit(boxes: Box[], width: number, height: number, left = 0): Camera {
  if (!boxes.length) return origin
  const b = bounds(boxes)
  const zoom = Math.max(
    0.02,
    Math.min(1.5, (width - left - 96) / b.width, (height - 160) / b.height),
  )
  return {
    zoom,
    tx: (width + left - b.width * zoom) / 2 - b.x * zoom,
    ty: (height - 48 - b.height * zoom) / 2 - b.y * zoom,
  }
}
type Entry = { id: string; minX: number; minY: number; maxX: number; maxY: number }
export class Spatial {
  tree = new RBush<Entry>()
  entries = new Map<string, Entry>()
  heights = new Map<string, number>()
  box(c: Card): Box {
    return {
      x: c.x,
      y: c.y,
      width: c.width,
      height:
        this.heights.get(c.id) ??
        (c.payload.kind === 'image' ? c.width / c.payload.ratio + 44 : 86),
    }
  }
  remove(id: string) {
    const prev = this.entries.get(id)
    if (prev) this.tree.remove(prev)
    this.entries.delete(id)
  }
  update(c: Card) {
    this.remove(c.id)
    const { x, y, width, height } = this.box(c)
    const e = { id: c.id, minX: x, minY: y, maxX: x + width, maxY: y + height }
    this.tree.insert(e)
    this.entries.set(c.id, e)
  }
  query(b: Box) {
    return this.tree
      .search({ minX: b.x, minY: b.y, maxX: b.x + b.width, maxY: b.y + b.height })
      .map((e) => e.id)
  }
}
