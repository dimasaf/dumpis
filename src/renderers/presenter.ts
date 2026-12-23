import { color, palette, type Card, type Line } from '../domain/model'
import { world } from '../geometry'
import { createSnap } from '../geometry/snapping'
import { detailAt } from './detail'
import { CurveIndex } from '../geometry/curves'
import { get, handle, spatial, useBoard } from '../state/workspace'
import type { CardView, Detail, Renderer } from './contract'

export function presentBoard(host: HTMLElement, renderer: Renderer) {
  renderer.mount(host, handle)
  const cache = new Map<string, CardView>()
  const mode =
    import.meta.env.MODE === 'benchmark'
      ? (new URLSearchParams(location.search).get('cull') ?? 'tree')
      : 'tree'
  const curves = new CurveIndex()
  let dirty = true
  let cards: CardView[] = [],
    lines: Line[] = []
  let scheduled = 0
  let band: Detail | undefined
  const snap = createSnap(spatial, (id) => {
    const { scene, focus, loose } = get()
    const card = scene.nodes[id]
    return !!card && (!focus || card.groupId === focus) && (!loose || !card.groupId)
  })
  function draw() {
    scheduled = 0
    const { scene: graph, camera, selected, editing, focus, loose, hover, tool, counts } = get()
    const z = camera.zoom
    band = detailAt(z, band)
    const viewport = {
      ...world({ x: -160, y: -160 }, camera),
      width: (innerWidth + 320) / z,
      height: (innerHeight + 320) / z,
    }
    if (dirty && mode === 'tree') {
      curves.sync(graph.nodes, graph.edges, spatial)
      dirty = false
    }
    const overview = band === 'groups'
    const edges = overview
      ? []
      : mode === 'tree'
        ? curves.query(viewport)
        : Object.values(graph.edges)
    const ids = new Set<string>(
      overview ? [] : mode === 'tree' ? spatial.query(viewport) : Object.keys(graph.nodes),
    )
    for (const id of selected) ids.add(id)
    if (editing) ids.add(editing)
    const focused = document.activeElement?.closest('[data-id]')?.getAttribute('data-id')
    if (focused) ids.add(focused)
    const show = (c: Card) => c && (!focus || c.groupId === focus) && (!loose || !c.groupId)
    const filtered =
      focus || loose
        ? edges.filter((e) => show(graph.nodes[e.sourceId]) && show(graph.nodes[e.targetId]))
        : edges
    // Keep only geometry for crossings. An offscreen endpoint must not decode a photo.
    const endpoints = new Set<string>()
    for (const edge of filtered) {
      if (!ids.has(edge.sourceId)) endpoints.add(edge.sourceId)
      if (!ids.has(edge.targetId)) endpoints.add(edge.targetId)
    }
    for (const id of endpoints) ids.add(id)
    const next: CardView[] = []
    for (const id of ids) {
      const card = graph.nodes[id]
      if (!show(card)) continue
      const group = graph.groups[card.groupId ?? '']
      const fill = palette[color(card, group)][1]
      const detail = editing === id ? 'full' : band
      const highlight = !!hover && hover === card.groupId
      const endpoint = endpoints.has(id)
      const childCount =
        card.payload.kind === 'portal' ? (counts.get(card.payload.childCanvasId) ?? 0) : undefined
      const prev = cache.get(id)
      const box = spatial.box(card)
      const data =
        prev &&
        prev.card === card &&
        prev.detail === detail &&
        prev.endpoint === endpoint &&
        prev.childCount === childCount &&
        prev.editing === (editing === id) &&
        prev.fill === fill &&
        prev.highlight === highlight &&
        prev.box.height === box.height
          ? prev
          : {
              id,
              card,
              box,
              fill,
              detail,
              editing: editing === id,
              highlight,
              endpoint,
              childCount,
            }
      cache.set(id, data)
      next.push(data)
    }
    if (cards.length !== next.length || next.some((x, i) => x !== cards[i])) {
      for (const c of cards) if (!ids.has(c.id)) cache.delete(c.id)
      cards = next
    }
    if (lines.length !== filtered.length || filtered.some((x, i) => x !== lines[i]))
      lines = filtered
    renderer.present({
      snap,
      camera,
      cards,
      lines,
      selected,
      tool,
      editingId: editing,
      cull: mode === 'flow' && !editing,
    })
  }
  function schedule() {
    scheduled ||= requestAnimationFrame(draw)
  }
  draw()
  const stop = useBoard.subscribe((s, p) => {
    if (
      s.scene.nodes !== p.scene.nodes ||
      s.scene.edges !== p.scene.edges ||
      s.measure !== p.measure
    )
      dirty = true
    if (s.camera !== p.camera || s.measure !== p.measure) schedule()
    else if (
      s.scene !== p.scene ||
      s.selected !== p.selected ||
      s.editing !== p.editing ||
      s.tool !== p.tool ||
      s.focus !== p.focus ||
      s.hover !== p.hover ||
      s.loose !== p.loose
    )
      draw()
  })
  window.addEventListener('resize', schedule)
  return () => {
    stop()
    window.removeEventListener('resize', schedule)
    cancelAnimationFrame(scheduled)
    renderer.dispose()
  }
}
