import { create as createStore } from 'zustand'
import { CameraTrail } from './cameraTrail'
import {
  base,
  emptyGraph,
  note,
  uid,
  type Camera,
  type Canvas,
  type CanvasView,
  type Card,
  type Graph,
  type Inbox,
  type Payload,
  type Point,
  type Group,
  type Line,
  type Side,
  title,
} from '../domain/model'
import { add, apply, deletion, invert, remove, replace, type Command } from '../domain/commands'
import { bounds, fit, origin, screen, world, zoomAt } from '../geometry'
import { vacant } from '../geometry/placement'
import { canvasScene, canvasPath, pack, projection, unpack } from '../domain/portals'
import { activate, canvasCounts, spatial } from './views'
import { resetSearch, updateSearch } from './search'
import type { SearchHit } from '../domain/search'
export { spatial }
import { blankDraft, Conflict, repository, type Draft } from '../storage/repository'
import { queue, type Status } from '../storage/queue'
import { prepareSession, startSession } from '../account/session'
import { assetIds } from '../domain/images'
import type { Intent, Tool } from '../renderers/contract'

type Panel =
  | 'account'
  | 'search'
  | 'inbox'
  | 'capture'
  | 'backup'
  | 'group'
  | 'move'
  | 'line'
  | 'connect'
  | 'keys'
  | 'images'
  | 'pack'
  | 'unpack'
  | 'tidy'
  | { serendipity: Card; held: boolean }
type State = {
  graph: Graph
  scene: Graph
  counts: Map<string, number>
  canvas?: Canvas
  camera: Camera
  selected: Set<string>
  editing?: string
  tool: Tool
  panel?: Panel
  sidebar: boolean
  minimap: boolean
  overview?: Camera
  hidden: boolean
  active?: string
  focus?: string
  hover?: string
  loose: boolean
  line?: string
  status: Status
  error?: string
  draft: Draft
  savingCapture: boolean
  restoring: boolean
  importing: number
  groupEdit?: string
  measure: number
  remote: boolean
}
export const useBoard = createStore<State>(() => ({
  graph: emptyGraph(),
  scene: emptyGraph(),
  counts: new Map(),
  selected: new Set(),
  camera: origin,
  tool: 'select',
  sidebar: true,
  minimap: false,
  hidden: false,
  status: 'Saved locally',
  draft: blankDraft(),
  savingCapture: false,
  restoring: false,
  importing: 0,
  loose: false,
  measure: 0,
  remote: false,
}))
export const get = useBoard.getState,
  set = useBoard.setState
type HistoryEntry = { cmd: Command; canvasId: string }
const past: HistoryEntry[] = [],
  future: HistoryEntry[] = []
const views = new Map<string, CanvasView>()
let session: { initial: Card; creation?: Command } | undefined
let prior: Camera | undefined
let channel: BroadcastChannel | undefined
queue.notify = (status) => set({ status })
export function hydrate({
  canvas,
  graph,
  prefs,
  draft,
}: Awaited<ReturnType<typeof repository.load>>) {
  views.clear()
  trails.clear()
  prior = canvas.prior
  resetSearch(graph)
  set({
    ...activate(graph, canvas),
    graph,
    counts: canvasCounts(graph),
    draft,
    sidebar: prefs.sidebar && innerWidth >= 900,
    minimap: prefs.minimap ?? false,
    panel: location.pathname === '/capture' ? 'capture' : undefined,
  })
}
export function hasWork() {
  const { graph, draft } = get()
  if (draft.text || draft.image || draft.target) return true
  for (const table of [graph.nodes, graph.inbox, graph.groups])
    for (const key in table) if (table[key]) return true
  return false
}
export async function start() {
  try {
    await prepareSession()
    if (navigator.locks) {
      // A shared lock lives as long as this tab's history, drafts and pending writes.
      const name = repository.name + '-asset-history'
      await navigator.locks.request(name, { ifAvailable: true }, async (lock) => {
        if (lock) await repository.collectOrphans()
      })
      const ready = Promise.withResolvers<void>()
      void navigator.locks
        .request(name, { mode: 'shared' }, () => {
          ready.resolve()
          return Promise.race([])
        })
        .catch(ready.reject)
      await ready.promise
    }
    hydrate(await repository.load())
    if ('BroadcastChannel' in window) {
      channel = new BroadcastChannel(repository.name + '-commits')
      channel.onmessage = () => set({ remote: true })
      queue.publish = () => channel?.postMessage('changed')
    }
    startSession()
    window.addEventListener('pagehide', () => void queue.flush())
    window.addEventListener('blur', () => void queue.flush())
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void queue.flush()
    })
  } catch {
    set({
      error: 'Can’t open local storage. Check your browser’s site permissions and available space.',
    })
  }
}
export function toggleMinimap() {
  const minimap = !get().minimap
  set({ minimap })
  queue.enqueue({ key: 'minimap', write: () => repository.preferences({ minimap }) })
}
export function tidyUp() {
  if (get().selected.size > 1) open('tidy')
}
export function toggleSidebar() {
  const sidebar = !get().sidebar
  set({ sidebar })
  queue.enqueue({ key: 'sidebar', write: () => repository.preferences({ sidebar }) })
}
function project(cmd: Command) {
  const s = get()
  const id = s.canvas!.id
  const graph = apply(s.graph, cmd)
  let recount = false
  for (const { before, after } of cmd) {
    const old = before?.table === 'nodes' ? before : undefined
    const next = after?.table === 'nodes' ? after : undefined
    if (old?.canvasId !== next?.canvasId) recount = true
    if (next?.canvasId === id) spatial.update(next)
    else if (old?.canvasId === id) spatial.remove(old.id)
  }
  const scene = canvasScene(graph, id)
  const active = scene.groups[s.active ?? '']?.id,
    focus = scene.groups[s.focus ?? '']?.id
  const counts = recount ? canvasCounts(graph) : s.counts
  set({ graph, scene, counts, active, focus })
  updateSearch(cmd, graph)
  if (s.focus !== focus || s.active !== active) remember()
}
function change(cmd: Command, key?: string) {
  queue.save(cmd, key)
  project(cmd)
}
export function captured(item: Card | Inbox) {
  if (item.table === 'nodes') navigate(item.canvasId)
  const cmd = [add(item)]
  project(cmd)
  record(cmd)
  queue.publish()
  if (item.table === 'nodes') reveal({ id: item.id, table: 'nodes', name: '' })
}
function record(cmd: Command) {
  if (!cmd.length) return
  past.push({ cmd, canvasId: get().canvas!.id })
  if (past.length > 150) past.shift()
  future.length = 0
}
export function commit(cmd: Command) {
  if (!cmd.length) return
  finish()
  change(cmd)
  record(cmd)
}
export function undo(redo = false) {
  finish()
  const entry = (redo ? future : past).pop()
  if (!entry) return
  navigate(entry.canvasId)
  change(redo ? entry.cmd : invert(entry.cmd))
  const target = redo ? past : future
  target.push(entry)
  set({ selected: new Set(), line: undefined })
}
export function finish() {
  if (!session) return
  const { initial, creation } = session
  session = undefined
  const card = get().graph.nodes[initial.id]
  const empty =
    card &&
    (card.payload.kind === 'text' || card.payload.kind === 'note') &&
    !title(card.payload).trim() &&
    !assetIds(card.payload).length
  if (creation && empty) {
    change(invert(creation))
    select([])
  } else if (creation)
    record(creation.map((part) => (part.after?.id === initial.id ? add(card) : part)))
  else if (card && card !== initial) record([replace(initial, card)])
  set({ editing: undefined })
  void queue.flush()
}
export function updateBody(id: string, payload: Payload, attachment = false) {
  const c = get().graph.nodes[id]
  if (!c || get().editing !== id) return
  change([replace(c, { ...c, payload })], attachment ? undefined : 'edit-' + id)
}
export function open(panel?: Panel) {
  finish()
  set({ panel, overview: undefined })
}
export function toggleControls() {
  set({ hidden: !get().hidden })
}
export function select(ids: string[]) {
  if (get().editing && !ids.includes(get().editing!)) finish()
  set({ selected: new Set(ids), line: undefined })
}
let animation = 0
function remember(entered = false) {
  const { canvas, camera: viewport, focus, active, loose } = get()
  if (!canvas) return
  const view = { viewport, focus, active, loose, prior }
  views.set(canvas.id, view)
  queue.enqueue(
    {
      key: entered ? undefined : 'camera-' + canvas.id,
      write: () => repository.remember(canvas, view, entered),
    },
    entered ? 0 : 150,
  )
}
export function navigate(id: string) {
  const canvas = get().graph.canvases[id]
  if (!canvas || get().canvas?.id === id) return
  finish()
  cancelAnimationFrame(animation)
  remember()
  const view = views.get(id) ?? canvas
  prior = view.prior
  set({ ...activate(get().graph, canvas, view), overview: undefined })
  remember(true)
}
export function parentCanvas() {
  const { canvas, graph } = get()
  if (canvas?.parentPortalId) navigate(graph.nodes[canvas.parentPortalId].canvasId)
}
export function rootView(loose = false) {
  const { graph, canvas } = get()
  navigate(canvasPath(graph, canvas!.id)[0].id)
  if (!loose) return focusGroup()
  finish()
  prior = undefined
  set({ loose: true, active: undefined, focus: undefined, selected: new Set() })
  frame()
}
const trails = new Map<string, CameraTrail>()
function trail() {
  const id = get().canvas!.id
  let current = trails.get(id)
  if (!current) trails.set(id, (current = new CameraTrail()))
  return current
}
export function cameraStep(forward = false) {
  const target = trail().step(get().camera, forward)
  if (target) settle(target)
}
function settle(camera: Camera, persist = true) {
  cancelAnimationFrame(animation)
  set({ camera })
  if (persist) remember()
}
export function camera(camera: Camera, persist = true, motion = false) {
  if (persist) trail().record(get().camera, camera, motion ? performance.now() : undefined)
  settle(camera, persist)
}
export function fly(to: Camera) {
  const from = get().camera,
    start = performance.now()
  trail().record(from, to)
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return settle(to)
  function tick() {
    const t = Math.min(1, (performance.now() - start) / 260),
      s = 1 - (1 - t) ** 3
    if (t === 1) return settle(to)
    set({
      camera: {
        tx: from.tx + (to.tx - from.tx) * s,
        ty: from.ty + (to.ty - from.ty) * s,
        zoom: from.zoom + (to.zoom - from.zoom) * s,
      },
    })
    animation = requestAnimationFrame(tick)
  }
  cancelAnimationFrame(animation)
  tick()
}
export const center = () => ({ x: innerWidth / 2, y: innerHeight / 2 })
export function zoom(value: number) {
  fly(zoomAt(get().camera, center(), Math.max(0.02, Math.min(4, value))))
}
function fitCards(cards: Card[]) {
  return fit(
    cards.map((c) => spatial.box(c)),
    innerWidth,
    innerHeight,
    get().sidebar && innerWidth > 900 ? 264 : 0,
  )
}
export function beginOverview() {
  const { overview, scene, focus, loose } = get()
  if (overview) return
  const boxes = Object.values(scene.nodes)
    .filter((c) => (!focus || c.groupId === focus) && (!loose || !c.groupId))
    .map((c) => spatial.box(c))
  if (!boxes.length) return
  cancelAnimationFrame(animation)
  const b = bounds(boxes)
  const zoom = Math.min((innerWidth - 80) / b.width, (innerHeight - 144) / b.height, 1.5)
  set({
    overview: {
      zoom,
      tx: innerWidth / 2 - (b.x + b.width / 2) * zoom,
      ty: (innerHeight - 48) / 2 - (b.y + b.height / 2) * zoom,
    },
  })
}
export function endOverview(pointer?: Point) {
  const { overview, camera: current } = get()
  if (!overview) return
  set({ overview: undefined })
  if (pointer) camera(zoomAt(overview, pointer, current.zoom))
}
export function frame(cards?: Card[]) {
  const { scene, loose, focus } = get()
  fly(
    fitCards(
      cards ??
        Object.values(scene.nodes).filter(
          (c) => (!loose || !c.groupId) && (!focus || c.groupId === focus),
        ),
    ),
  )
}
export function focusGroup(id?: string, isolate = false) {
  finish()
  const s = get()
  // The first click frames the group; the second must not overwrite its return view.
  if (!isolate) prior = id ? s.camera : undefined
  set({ active: id, focus: isolate ? id : undefined, loose: false, selected: new Set() })
  frame(Object.values(s.scene.nodes).filter((c) => !id || c.groupId === id))
}
export function leaveFocus() {
  set({ focus: undefined, active: undefined })
  const previous = prior
  prior = undefined
  if (previous) fly(previous)
  else remember()
}
export function edit(id: string, creation?: Command) {
  if (get().editing === id) return
  finish()
  const card = get().scene.nodes[id]
  if (!card) return
  if (card.payload.kind === 'portal') return navigate(card.payload.childCanvasId)
  if (card.payload.kind === 'link') return
  if (get().camera.zoom < 0.8)
    camera({
      tx: innerWidth / 2 - card.x - card.width / 2,
      ty: innerHeight / 2 - card.y - 50,
      zoom: 1,
    })
  const view = get().camera
  const point = screen(card, view)
  const dx = Math.max(
    12 - point.x,
    Math.min(0, innerWidth - 16 - point.x - Math.min(innerWidth - 28, card.width * view.zoom)),
  )
  const dy = Math.max(12 - point.y, Math.min(0, innerHeight - 155 - point.y))
  if (dx || dy) camera({ ...view, tx: view.tx + dx, ty: view.ty + dy })
  session = { initial: card, creation }
  set({ selected: new Set([id]), editing: id, tool: 'select', line: undefined })
}
export function makeCard(payload: Payload, at: Point, groupId = get().focus): Card {
  const canvas = get().canvas!
  return {
    ...base(canvas.workspaceId),
    table: 'nodes',
    canvasId: canvas.id,
    width: payload.kind === 'image' ? 320 : 240,
    ...at,
    groupId,
    payload,
  }
}
export function makeLine(
  a: Card,
  b: Card,
  sourceSide: Side = 'right',
  targetSide: Side = 'left',
): Line {
  return {
    ...base(a.workspaceId),
    table: 'edges',
    canvasId: projection(get().graph, a, b).canvasId,
    sourceId: a.id,
    targetId: b.id,
    sourceSide,
    targetSide,
    direction: 'forward',
  }
}
export function create(at: Point, payload: Payload = note(), source?: Card, side?: Side) {
  finish()
  const card = makeCard(payload, at, source?.groupId ?? get().focus)
  const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const
  const cmd = [add(card)]
  if (source && side) cmd.push(add(makeLine(source, card, side, opposite[side])))
  set({ tool: 'select', loose: false })
  insert(card, cmd)
}
export function combine(source: Card, other: Card) {
  const at = { x: source.x + source.width + 72, y: source.y }
  const card = makeCard(note(), at, source.groupId)
  Object.assign(card, vacant(card, spatial, []))
  const second =
    other.x > card.x
      ? makeLine(other, card, 'left', 'right')
      : other.y > card.y
        ? makeLine(other, card, 'top', 'bottom')
        : makeLine(other, card, 'bottom', 'top')
  insert(card, [add(card), add(makeLine(source, card)), add(second)])
}
function insert(card: Card, cmd: Command) {
  change(cmd)
  if (card.payload.kind === 'note' || card.payload.kind === 'text') edit(card.id, cmd)
  else {
    record(cmd)
    select([card.id])
  }
}
export function selectedCards() {
  const { selected, scene } = get()
  return [...selected].map((id) => scene.nodes[id]).filter(Boolean)
}
export function erase() {
  finish()
  const { line, selected, graph } = get()
  const portals = selectedCards().filter((c) => c.payload.kind === 'portal')
  if (!line && portals.length) {
    select([portals[0].id])
    return open('unpack')
  }
  commit(deletion(graph, line ? new Set([line]) : selected))
  select([])
  set({ panel: undefined })
}
export function duplicate() {
  finish()
  if (selectedCards().some((c) => c.payload.kind === 'portal')) return
  const copies = selectedCards().map((c) => ({
    ...c,
    ...base(c.workspaceId),
    x: c.x + 32,
    y: c.y + 32,
  }))
  commit(copies.map(add))
  select(copies.map((c) => c.id))
}
export function updateCard(id: string, fields: Partial<Card>) {
  finish()
  const c = get().graph.nodes[id]
  if (c) commit([replace(c, { ...c, ...fields })])
}
export function moveTo(groupId?: string, group?: Group) {
  finish()
  const { scene: graph, selected } = get()
  if (groupId && !group && !graph.groups[groupId]) return
  const cmd = selectedCards()
    .filter((c) => c.groupId !== groupId)
    .map((c) => replace(c, { ...c, groupId }))
  for (const g of Object.values(graph.groups))
    if (g.mainNodeId && selected.has(g.mainNodeId) && g.id !== groupId)
      cmd.push(replace(g, { ...g, mainNodeId: null }))
  if (group) cmd.push(add(group))
  commit(cmd)
  set({ panel: undefined, active: groupId, loose: false, focus: undefined })
  remember()
}
export function reorder(id: string, at: number) {
  const groups = Object.values(get().scene.groups).sort((a, b) => a.order - b.order)
  const from = groups.findIndex((g) => g.id === id)
  if (from < 0 || at < 0 || at >= groups.length || from === at) return
  groups.splice(at, 0, ...groups.splice(from, 1))
  commit(groups.flatMap((g, order) => (g.order === order ? [] : [replace(g, { ...g, order })])))
}
export function packSelection(name: string) {
  const cards = selectedCards()
  if (!cards.length || !name.trim()) return
  const { graph, canvas } = get()
  const area = bounds(cards.map((c) => spatial.box(c)))
  const childId = uid()
  const portal = makeCard(
    { kind: 'portal', title: name.trim(), childCanvasId: childId },
    { x: area.x + area.width / 2 - 120, y: area.y + area.height / 2 - 43 },
  )
  const child: Canvas = {
    ...base(canvas!.workspaceId, childId),
    table: 'canvases',
    name: name.trim(),
    parentPortalId: portal.id,
    viewport: fitCards(cards),
  }
  commit(pack(graph, cards, portal, child))
  select([portal.id])
  set({ panel: undefined })
}
export function unpackSelection() {
  const [portal] = selectedCards()
  if (portal?.payload.kind !== 'portal') return
  const id = portal.payload.childCanvasId
  const { graph } = get()
  const members = Object.values(graph.nodes).filter((c) => c.canvasId === id)
  commit(unpack(graph, portal))
  set({ panel: undefined, loose: false })
  select(members.map((c) => c.id))
  remember()
}
export function reveal(hit: SearchHit) {
  const { graph } = get()
  const row = graph[hit.table][hit.id]
  if (!row) return
  if (row.table === 'inbox') return open('inbox')
  navigate(row.canvasId)
  if (row.table === 'groups') return focusGroup(row.id)
  const edge = get().scene.edges[row.id]
  const cards =
    row.table === 'nodes' ? [row] : [graph.nodes[edge.sourceId], graph.nodes[edge.targetId]]
  prior = undefined
  set({ focus: undefined, loose: false, active: row.table === 'nodes' ? row.groupId : undefined })
  select(cards.map((c) => c.id))
  frame(cards)
}
export function dissolve(g: Group) {
  commit([
    remove(g),
    ...Object.values(get().graph.nodes)
      .filter((c) => c.groupId === g.id)
      .map((c) => replace(c, { ...c, groupId: undefined })),
  ])
  set({ focus: undefined, active: undefined, panel: undefined })
}
export function rescue() {
  const { graph, camera, draft } = get()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify({ graph, camera, draft })], { type: 'application/json' }),
  )
  a.download = 'thoughts-rescue.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
export async function preserveConflict() {
  const error = queue.error
  if (!(error instanceof Conflict)) return
  finish()
  const ids = new Set(
    queue.jobs.flatMap((j) => j.command?.map((c) => (c.after ?? c.before)!.id) ?? []),
  )
  const cards = [...ids].map((id) => get().graph.nodes[id]).filter(Boolean)
  if (
    !cards.length ||
    cards.some((c) => c.payload.kind === 'portal') ||
    queue.jobs.some((j) => j.command?.some((c) => c.after?.table !== 'nodes'))
  )
    return rescue()
  try {
    await repository.commit(
      cards.map((c) =>
        add({ ...c, ...base(c.workspaceId, uid()), groupId: undefined, x: c.x + 48, y: c.y + 48 }),
      ),
    )
    location.reload()
  } catch {
    rescue()
  }
}
export function handle(i: Intent) {
  const s = get(),
    g = s.scene
  switch (i.kind) {
    case 'camera':
      if (!s.overview) camera(i.camera, true, true)
      return
    case 'measure': {
      if (g.nodes[i.id] !== i.card || spatial.heights.get(i.id) === i.height) return
      spatial.heights.set(i.id, i.height)
      spatial.update(i.card)
      set({ measure: s.measure + 1 })
      return
    }
    case 'selection':
      return select(i.ids)
    case 'edit':
      return edit(i.id)
    case 'blank':
      if (i.double || s.tool === 'note') create(world(i.at, s.camera))
      else {
        finish()
        select([])
        set({ tool: 'select' })
      }
      return
    case 'resize': {
      const width = Math.max(160, i.width)
      const card = g.nodes[i.id]
      if (s.editing === i.id) return change([replace(card, { ...card, width })])
      return updateCard(i.id, { width })
    }
    case 'drag':
      // Invalidate a pending layout before it can move the drag origin.
      if (i.phase === 'move') return set({ selected: new Set(s.selected) })
      if (i.phase === 'end') {
        finish()
        const group =
          i.at &&
          document.elementFromPoint(i.at.x, i.at.y)?.closest<HTMLElement>('[data-drop-group]')
            ?.dataset.dropGroup
        if (group !== undefined) {
          select([...i.positions.keys()])
          return moveTo(group || undefined)
        }
        commit(
          [...i.positions]
            .filter(([id]) => g.nodes[id])
            .map(([id, p]) =>
              replace(get().graph.nodes[id], { ...get().graph.nodes[id], x: p.x, y: p.y }),
            ),
        )
      }
      return
    case 'connect': {
      const source = g.nodes[i.from]
      if (!source) return
      if (i.to && i.to !== i.from)
        commit([add(makeLine(source, g.nodes[i.to], i.side, i.targetSide))])
      else if (!i.to) create(world(i.at, s.camera), note(), source, i.side)
      set({ tool: 'select' })
      return
    }
    case 'line':
      open('line')
      set({ line: i.id, selected: new Set() })
  }
}
