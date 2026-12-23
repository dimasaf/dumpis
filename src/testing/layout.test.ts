import 'fake-indexeddb/auto'
import ELK from 'elkjs/lib/elk.bundled.js'
import { expect, it } from 'vitest'
import { add, apply } from '../domain/commands'
import { note, base, type Box, type Card, type Group, type Line } from '../domain/model'
import { bounds } from '../geometry'
import { layout, type LayoutInput, type LayoutKind } from '../geometry/layout'
import { cancelLayout, tidy, useTidy } from '../state/tidy'
import { get, handle, select, set, spatial, undo } from '../state/workspace'
import { activate } from '../state/views'
import { queue } from '../storage/queue'
import { repository } from '../storage/repository'

const boxes = [
  { x: 30, y: 20, width: 280, height: 230 },
  { x: -100, y: 20, width: 200, height: 65 },
  { x: 300, y: -50, width: 170, height: 480 },
  { x: 0, y: 40, width: 400, height: 110 },
]
function input(kind: LayoutKind): LayoutInput {
  return {
    job: 'test',
    revision: 1,
    workspaceId: 'w',
    canvasId: 'c',
    kind,
    boxes: boxes.map((box) => ({ ...box })),
    mains: [1],
    links: [
      [0, 1],
      [1, 2],
    ],
  }
}
function center(items: Box[]) {
  const { x, y, width, height } = bounds(items)
  return [x + width / 2, y + height / 2]
}

it.each(['Flow', 'Tree', 'Grid'] as const)('centers %s on measured bounds', async (kind) => {
  const request = input(kind)
  if (kind === 'Tree') request.links.push([2, 0])
  const positions = await layout(request, new ELK())
  expect(center(boxes.map((box, i) => ({ ...box, ...positions[i] })))).toEqual(center(boxes))
  const [a, b, c, d] = positions
  if (kind === 'Grid') {
    expect(c.y).toBe(b.y)
    expect(c.x + boxes[2].width).toBeLessThan(b.x)
    expect(c.y + boxes[2].height).toBeLessThan(a.y)
    expect(a.x).toBe(c.x)
    expect(d.x).toBe(b.x)
  } else if (kind === 'Tree') {
    expect(b.y + boxes[1].height).toBeLessThan(Math.min(a.y, c.y))
    expect(Math.max(a.y, c.y)).toBeLessThan(Math.min(a.y + boxes[0].height, c.y + boxes[2].height))
  } else {
    expect(a.x + boxes[0].width).toBeLessThan(b.x)
    expect(b.x + boxes[1].width).toBeLessThan(c.x)
  }
})

it('breaks cycles without losing disconnected cards when workers are unavailable', async () => {
  const request = input('Flow')
  request.links.push([2, 0])
  const [a, b, c, d] = await layout(request, new AbortController().signal)
  expect(a.x + boxes[0].width).toBeLessThan(b.x)
  expect(b.x + boxes[1].width).toBeLessThan(c.x)
  expect(d.x + boxes[3].width).toBeLessThan(a.x)
})

it('cancels obsolete layouts but accepts camera changes and undoes only selected positions', async () => {
  const { canvas, graph: empty } = await repository.load()
  const row = (id: string) => ({ ...base(canvas.workspaceId, id), canvasId: canvas.id })
  const cards: Card[] = boxes.map(({ x, y, width }, index) => ({
    ...row(String(index)),
    table: 'nodes',
    payload: note(String(index)),
    groupId: 'g',
    x,
    y,
    width,
  }))
  const group: Group = {
    ...row('g'),
    table: 'groups',
    name: 'Ideas',
    mainNodeId: '1',
    palette: 1,
    order: 0,
  }
  const edges: Line[] = ['0', '2', '3'].map((sourceId) => ({
    ...row(`edge-${sourceId}`),
    table: 'edges',
    sourceId,
    targetId: '1',
    direction: 'forward',
    sourceSide: 'right',
    targetSide: 'left',
  }))
  const changes = [...cards, ...edges, group].map(add)
  const graph = apply(empty, changes)
  try {
    await repository.commit(changes)
    set({ graph, ...activate(graph, canvas) })
    const ids = ['0', '1', '2']
    select(ids)
    const stale = tidy('Grid')
    select(['0'])
    await stale
    expect(get().graph).toBe(graph)
    select(ids)
    const resized = tidy('Tree')
    handle({ kind: 'measure', id: '1', card: cards[1], height: 420 })
    await resized
    expect(get().graph).toBe(graph)
    const obsolete = tidy('Flow')
    const revised = { ...graph }
    set({ graph: revised })
    await obsolete
    expect(get().graph).toBe(revised)
    const cancelled = tidy('Grid')
    cancelLayout()
    await cancelled
    expect(get().graph).toBe(revised)
    const dragging = tidy('Flow')
    handle({ kind: 'drag', phase: 'move', positions: new Map([['0', { x: 40, y: 70 }]]) })
    await dragging
    expect(get().graph).toBe(revised)
    const accepted = tidy('Tree')
    const camera = { tx: 180, ty: -200, zoom: 0.04 }
    set({ camera })
    await accepted
    const { nodes } = get().graph
    expect(nodes['1'].y + 420).toBeLessThan(Math.min(nodes['0'].y, nodes['2'].y))
    expect(nodes['3']).toBe(cards[3])
    expect(get().graph.edges).toBe(graph.edges)
    expect(get().camera).toEqual(camera)
    expect(useTidy.getState().working).toBe(false)
    undo()
    expect(get().graph).toEqual(graph)
    await queue.flush()
    expect(queue.error).toBeUndefined()
  } finally {
    spatial.heights.clear()
    await repository.delete()
  }
})
