import { add, apply, remove, replace, type Command } from './commands'
import { emptyGraph, type Canvas, type Card, type Graph } from './model'

export function canvasPath(graph: Graph, id: string): Canvas[] {
  const path: Canvas[] = []
  const seen = new Set<string>()
  for (;;) {
    const canvas = graph.canvases[id]
    if (!canvas || seen.has(id)) throw Error('Invalid canvas hierarchy')
    seen.add(id)
    path.push(canvas)
    if (!canvas.parentPortalId) return path.reverse()
    const portal = graph.nodes[canvas.parentPortalId]
    if (portal?.payload.kind !== 'portal' || portal.payload.childCanvasId !== id)
      throw Error('Invalid parent portal')
    id = portal.canvasId
  }
}

// Only the scene substitutes portal IDs. The command log always retains the real endpoints.
export function projection(graph: Graph, a: Card, b: Card) {
  if (a.canvasId === b.canvasId) return { canvasId: a.canvasId, sourceId: a.id, targetId: b.id }
  const source = canvasPath(graph, a.canvasId),
    target = canvasPath(graph, b.canvasId)
  let i = 0
  while (i < source.length && source[i] === target[i]) i++
  if (!i) throw Error('Disconnected canvas hierarchy')
  return {
    canvasId: source[i - 1].id,
    sourceId: source[i]?.parentPortalId ?? a.id,
    targetId: target[i]?.parentPortalId ?? b.id,
  }
}

export function canvasScene(graph: Graph, id: string) {
  if (Object.keys(graph.canvases).length === 1) return graph
  const scene = emptyGraph()
  scene.canvases = graph.canvases
  scene.inbox = graph.inbox
  for (const key in graph.nodes)
    if (graph.nodes[key].canvasId === id) scene.nodes[key] = graph.nodes[key]
  for (const key in graph.groups)
    if (graph.groups[key].canvasId === id) scene.groups[key] = graph.groups[key]
  for (const key in graph.edges) {
    const edge = graph.edges[key]
    if (edge.canvasId !== id) continue
    scene.edges[key] =
      scene.nodes[edge.sourceId] && scene.nodes[edge.targetId]
        ? edge
        : { ...edge, ...projection(graph, graph.nodes[edge.sourceId], graph.nodes[edge.targetId]) }
  }
  return scene
}

function rehomeEdges(graph: Graph, cmd: Command) {
  const next = apply(graph, cmd)
  for (const edge of Object.values(graph.edges)) {
    const { canvasId } = projection(next, next.nodes[edge.sourceId], next.nodes[edge.targetId])
    if (canvasId !== edge.canvasId) cmd.push(replace(edge, { ...edge, canvasId }))
  }
  return cmd
}

export function pack(graph: Graph, cards: Card[], portal: Card, child: Canvas): Command {
  if (
    !cards.length ||
    portal.payload.kind !== 'portal' ||
    portal.payload.childCanvasId !== child.id ||
    child.parentPortalId !== portal.id ||
    graph.canvases[child.id] ||
    graph.nodes[portal.id] ||
    !graph.canvases[portal.canvasId] ||
    cards.some((c) => c.canvasId !== portal.canvasId || graph.nodes[c.id] !== c)
  )
    throw Error('Invalid subcanvas selection')
  const selected = new Set(cards.map((c) => c.id))
  const complete = new Set(cards.map((c) => c.groupId))
  for (const node of Object.values(graph.nodes))
    if (!selected.has(node.id)) complete.delete(node.groupId)
  const source = cards[0].groupId
  const groupId =
    source && !complete.has(source) && cards.every((c) => c.groupId === source) ? source : undefined
  const cmd: Command = [add(child)]
  let formerMainId: string | undefined
  for (const g of Object.values(graph.groups)) {
    if (complete.has(g.id)) cmd.push(replace(g, { ...g, canvasId: child.id }))
    else if (g.mainNodeId && selected.has(g.mainNodeId)) {
      if (groupId === g.id) formerMainId = g.mainNodeId
      cmd.push(replace(g, { ...g, mainNodeId: groupId === g.id ? portal.id : null }))
    }
  }
  for (const c of cards)
    cmd.push(
      replace(c, {
        ...c,
        canvasId: child.id,
        groupId: complete.has(c.groupId) ? c.groupId : undefined,
      }),
    )
  cmd.push(
    add({
      ...portal,
      groupId,
      payload: { ...portal.payload, origin: { x: portal.x, y: portal.y }, formerMainId },
    }),
  )
  return rehomeEdges(graph, cmd)
}

export function unpack(graph: Graph, portal: Card): Command {
  if (portal.payload.kind !== 'portal') throw Error('Expected a portal')
  const { childCanvasId, origin, formerMainId, title } = portal.payload
  const child = graph.canvases[childCanvasId]
  if (child?.parentPortalId !== portal.id) throw Error('Invalid child canvas')
  const canvasId = portal.canvasId
  const cmd: Command = [remove(child)]
  const linked = Object.values(graph.edges).some(
    (e) => e.sourceId === portal.id || e.targetId === portal.id,
  )
  // A direct link to the portal itself has no child endpoint. Keep its named anchor.
  cmd.push(
    linked
      ? replace(portal, { ...portal, payload: { kind: 'text', value: title } })
      : remove(portal),
  )
  for (const c of Object.values(graph.nodes))
    if (c.canvasId === child.id)
      cmd.push(
        replace(c, {
          ...c,
          canvasId,
          groupId: c.groupId ?? portal.groupId,
          x: c.x + portal.x - (origin?.x ?? portal.x),
          y: c.y + portal.y - (origin?.y ?? portal.y),
        }),
      )
  let order = Object.values(graph.groups).reduce(
    (max, g) => (g.canvasId === canvasId ? Math.max(g.order + 1, max) : max),
    0,
  )
  for (const g of Object.values(graph.groups)) {
    if (g.canvasId === child.id) cmd.push(replace(g, { ...g, canvasId, order: order++ }))
    else if (g.mainNodeId === portal.id) {
      const main = formerMainId && graph.nodes[formerMainId]
      cmd.push(
        replace(g, {
          ...g,
          mainNodeId: main && main.canvasId === child.id && !main.groupId ? main.id : null,
        }),
      )
    }
  }
  return rehomeEdges(graph, cmd)
}
