import type { Canvas, CanvasView, Graph } from '../domain/model'
import { canvasScene } from '../domain/portals'
import { Spatial } from '../geometry'

export const spatial = new Spatial()

export function activate(graph: Graph, canvas: Canvas, view: CanvasView = canvas) {
  const scene = canvasScene(graph, canvas.id)
  spatial.entries.clear()
  spatial.tree.clear()
  for (const card of Object.values(scene.nodes)) spatial.update(card)
  return {
    canvas,
    scene,
    camera: view.viewport,
    focus: scene.groups[view.focus ?? '']?.id,
    active: scene.groups[view.active ?? '']?.id,
    loose: !!view.loose,
    selected: new Set<string>(),
    line: undefined,
    hover: undefined,
    groupEdit: undefined,
    tool: 'select' as const,
  }
}

export function canvasCounts(graph: Graph) {
  const counts = new Map<string, number>()
  if (Object.keys(graph.canvases).length > 1)
    for (const id in graph.nodes) {
      const { canvasId } = graph.nodes[id]
      counts.set(canvasId, (counts.get(canvasId) ?? 0) + 1)
    }
  return counts
}
