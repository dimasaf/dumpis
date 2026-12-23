import type { ELK } from 'elkjs/lib/elk-api'
import type { Box, Point } from '../domain/model'
import { bounds } from './index'

export type LayoutKind = 'Flow' | 'Tree' | 'Grid'
type Link = [number, number]
type LayoutStamp = { job: string; workspaceId: string; canvasId: string; revision: number }
export type LayoutInput = LayoutStamp & {
  kind: LayoutKind
  boxes: Box[]
  links: Link[]
  mains: number[]
}
export type LayoutResult = LayoutStamp & { positions?: Point[] }

// Walk undirected connections from each main first. Never reverse or drop stored lines.
function forest({ boxes, links, mains }: LayoutInput) {
  const neighbors = boxes.map((): number[] => [])
  for (const [a, b] of links) {
    neighbors[a].push(b)
    neighbors[b].push(a)
  }
  const seen = new Set<number>()
  const edges: Link[] = []
  function visit(root: number) {
    if (seen.has(root)) return
    seen.add(root)
    const queue = [root]
    for (const parent of queue)
      for (const child of neighbors[parent]) {
        if (seen.has(child)) continue
        seen.add(child)
        edges.push([parent, child])
        queue.push(child)
      }
  }
  mains.forEach(visit)
  neighbors.forEach((_, i) => visit(i))
  return edges
}

function grid(boxes: Box[]) {
  const order = Array.from(boxes.keys()).sort(
    (a, b) => boxes[a].y - boxes[b].y || boxes[a].x - boxes[b].x,
  )
  const columns = Math.ceil(Math.sqrt(order.length))
  const widths = new Array<number>(columns).fill(0)
  order.forEach((index, i) => {
    const column = i % columns
    widths[column] = Math.max(widths[column], boxes[index].width)
  })
  let x = 0,
    y = 0,
    height = 0
  order.forEach((index, i) => {
    const column = i % columns
    if (!column && i) {
      y += height + 32
      x = height = 0
    }
    const box = boxes[index]
    box.x = x
    box.y = y
    x += widths[column] + 32
    height = Math.max(height, box.height)
  })
}

// Without a worker, rank in batches instead of blocking input inside synchronous ELK.
async function localLayers(boxes: Box[], links: Link[], down: boolean, signal: AbortSignal) {
  const next = boxes.map((): number[] => [])
  const incoming = new Int32Array(boxes.length)
  for (const [a, b] of links) {
    next[a].push(b)
    incoming[b]++
  }
  let layer = Array.from(boxes.keys()).filter((i) => !incoming[i])
  let offset = 0,
    placed = 0,
    cursor = 0
  while (placed < boxes.length) {
    if (!layer.length) {
      // Break a directed cycle at the first remaining card.
      while (incoming[cursor] < 0) cursor++
      layer.push(cursor)
    }
    const following: number[] = []
    let cross = 0,
      depth = 0
    for (const i of layer) {
      incoming[i] = -1
      const box = boxes[i]
      box.x = down ? cross : offset
      box.y = down ? offset : cross
      cross += (down ? box.width : box.height) + 32
      depth = Math.max(depth, down ? box.height : box.width)
      for (const child of next[i]) if (--incoming[child] === 0) following.push(child)
      if (++placed % 200 === 0) {
        const { promise, resolve } = Promise.withResolvers<void>()
        setTimeout(resolve, 0)
        await promise
        signal.throwIfAborted()
      }
    }
    layer = following
    offset += depth + 64
  }
}

export async function layout(input: LayoutInput, engine: ELK | AbortSignal): Promise<Point[]> {
  const { kind, boxes } = input
  const before = bounds(boxes)
  if (kind === 'Grid') grid(boxes)
  else {
    const down = kind === 'Tree'
    const links = down ? forest(input) : input.links
    if ('layout' in engine) {
      const graph = await engine.layout({
        id: 'root',
        layoutOptions: {
          'elk.algorithm': 'layered',
          'elk.direction': down ? 'DOWN' : 'RIGHT',
          'elk.spacing.nodeNode': '32',
          'elk.layered.spacing.nodeNodeBetweenLayers': '64',
        },
        children: boxes.map(({ width, height }, i) => ({ id: String(i), width, height })),
        edges: links.map(([a, b], i) => ({
          id: `e${i}`,
          sources: [String(a)],
          targets: [String(b)],
        })),
      })
      for (const { id, x, y } of graph.children!) {
        boxes[Number(id)].x = x!
        boxes[Number(id)].y = y!
      }
    } else await localLayers(boxes, links, down, engine)
  }
  const after = bounds(boxes)
  const dx = before.x - after.x + (before.width - after.width) / 2
  const dy = before.y - after.y + (before.height - after.height) / 2
  return boxes.map(({ x, y }) => ({ x: x + dx, y: y + dy }))
}
