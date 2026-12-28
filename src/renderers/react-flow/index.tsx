import { createRoot, type Root } from 'react-dom/client'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import {
  ReactFlow,
  Handle,
  Position,
  ConnectionMode,
  SelectionMode,
  BaseEdge,
  type ConnectionLineComponentProps,
  type Node,
  type Edge,
  type NodeProps,
  type EdgeProps,
  type OnNodesChange,
  type Viewport,
} from '@xyflow/react'
import '@xyflow/react/dist/base.css'
import type { Direction, Point, Side } from '../../domain/model'
import { arrowPath, arrowSize, bend, curvePath } from '../../geometry/curves'
import type { SnapResult } from '../../geometry/snapping'
import type { Renderer, Scene, CardView, Intent } from '../contract'
import { Content } from '../../editor/Content'

type Emit = (i: Intent) => void
type FlowNode = Node<{ view: CardView; emit: Emit }, 'card'>
const sides = [Position.Left, Position.Right, Position.Top, Position.Bottom]
const CardNode = memo(function CardNode({ data: { view, emit }, selected }: NodeProps<FlowNode>) {
  const { card, id, editing, fill, detail, highlight, box } = view
  const [preview, resize] = useState<number>()
  const drag = useRef<{ start: number; scale: number } | undefined>(undefined)
  function down(e: PointerEvent<HTMLButtonElement>) {
    e.stopPropagation()
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = {
      start: e.clientX,
      scale: e.currentTarget.parentElement!.getBoundingClientRect().width / card.width,
    }
  }
  function width(x: number) {
    return Math.round(Math.max(160, card.width + (x - drag.current!.start) / drag.current!.scale))
  }
  const full = detail === 'full'
  const handles = sides.map((side) => (
    <Handle key={side} position={side} id={side} type="source" aria-label={'Connect ' + side} />
  ))
  if (view.endpoint)
    return (
      <div aria-hidden="true" className="endpoint" style={{ width: box.width, height: box.height }}>
        {handles}
      </div>
    )
  return (
    <article
      data-card={id}
      data-detail={detail}
      className={[
        'card',
        card.payload.kind,
        editing ? 'editing' : '',
        highlight ? 'highlight' : '',
      ].join(' ')}
      style={{
        backgroundColor:
          card.payload.kind === 'text'
            ? 'transparent'
            : `color-mix(in srgb, ${fill} 68%, transparent)`,
        width: preview ?? card.width,
        height: full ? undefined : box.height,
      }}
    >
      <Content view={view} />
      {handles}
      {selected && (
        <button
          className="resize nodrag nopan"
          aria-label="Resize width"
          title="Resize width"
          onPointerDown={down}
          onPointerMove={(e) => {
            if (drag.current) resize(width(e.clientX))
          }}
          onPointerCancel={() => {
            drag.current = undefined
            resize(undefined)
          }}
          onPointerUp={(e) => {
            if (drag.current) emit({ kind: 'resize', id, width: width(e.clientX) })
            drag.current = undefined
            resize(undefined)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
              e.stopPropagation()
              emit({ kind: 'resize', id, width: card.width + (e.key === 'ArrowRight' ? 16 : -16) })
            }
          }}
        />
      )}
    </article>
  )
})
type FlowEdge = Edge<{ direction: Direction }>
const Curve = memo(function Curve(p: EdgeProps<FlowEdge>) {
  const a = { x: p.sourceX, y: p.sourceY }
  const d = { x: p.targetX, y: p.targetY }
  const { b, c, distance } = bend(a, d, p.sourcePosition, p.targetPosition)
  const direction = p.data?.direction ?? 'none'
  const size = arrowSize(distance, direction === 'both')
  return (
    <>
      <BaseEdge
        path={curvePath(a, b, c, d)}
        label={p.label}
        labelX={(a.x + 3 * b.x + 3 * c.x + d.x) / 8}
        labelY={(a.y + 3 * b.y + 3 * c.y + d.y) / 8}
        interactionWidth={12}
        labelBgStyle={{ fill: 'var(--canvas)' }}
        labelStyle={{ fill: '#f1f1f3', fontSize: 11 }}
      />
      {direction === 'both' && size >= 2 && (
        <path className="edge-arrow edge-arrow-start" d={arrowPath(a, b, c, d, size)} />
      )}
      {direction !== 'none' && size >= 2 && (
        <path className="edge-arrow edge-arrow-end" d={arrowPath(d, c, b, a, size)} />
      )}
    </>
  )
})
function ConnectionPreview(p: ConnectionLineComponentProps) {
  const a = { x: p.fromX, y: p.fromY }
  const d = { x: p.toX, y: p.toY }
  const { b, c } = bend(a, d, p.fromPosition, p.toPosition)
  return <path className="react-flow__connection-path" d={curvePath(a, b, c, d)} />
}
const nodeTypes = { card: CardNode },
  edgeTypes = { curve: Curve }
const proOptions = { hideAttribution: true }
const multi = ['Shift', 'Meta', 'Control']
function Surface({ scene, emit }: { scene: Scene; emit: Emit }) {
  const { cards, lines, camera, selected, tool, cull } = scene
  const latest = useRef(scene)
  latest.current = scene
  const cache = useRef(new Map<string, FlowNode>())
  const pending = useRef(new Map<string, Point>())
  const [preview, setPreview] = useState<SnapResult>()
  const scheduled = useRef(0)
  const dragPoint = useRef<Point | undefined>(undefined)
  const bypass = useRef(false)
  function trackDrag(event: MouseEvent | TouchEvent | React.MouseEvent) {
    if (!dragPoint.current) emit({ kind: 'drag', phase: 'move', positions: pending.current })
    bypass.current = event.altKey
    const point = 'touches' in event ? event.touches[0] : event
    if (point) dragPoint.current = { x: point.clientX, y: point.clientY }
  }
  const resolveDrag = useCallback((): SnapResult => {
    const s = latest.current
    return dragPoint.current && !bypass.current
      ? s.snap(pending.current, s.camera.zoom)
      : { positions: pending.current, guides: [] }
  }, [])
  const schedule = useCallback(() => {
    if (!pending.current.size || scheduled.current) return
    scheduled.current = requestAnimationFrame(() => {
      scheduled.current = 0
      const result = resolveDrag()
      // Keep the raw pointer positions independent from the rendered snapshot.
      if (result.positions === pending.current) pending.current = new Map(pending.current)
      setPreview(result)
    })
  }, [resolveDrag])
  useEffect(() => {
    function modifier(event: KeyboardEvent) {
      if (event.key !== 'Alt' || !dragPoint.current || event.repeat) return
      bypass.current = event.altKey
      schedule()
    }
    window.addEventListener('keydown', modifier, true)
    window.addEventListener('keyup', modifier, true)
    return () => {
      window.removeEventListener('keydown', modifier, true)
      window.removeEventListener('keyup', modifier, true)
      cancelAnimationFrame(scheduled.current)
    }
  }, [schedule])
  const nodes = useMemo(() => {
    const next = new Map<string, FlowNode>()
    for (const view of cards) {
      const { id, card } = view
      const pos = preview?.positions.get(id) ?? card
      const prev = cache.current.get(id)
      const active = selected.has(id)
      const node: FlowNode =
        prev &&
        prev.data.view === view &&
        prev.selected === active &&
        prev.position.x === pos.x &&
        prev.position.y === pos.y
          ? prev
          : {
              id,
              type: 'card',
              initialWidth: card.width,
              initialHeight: view.box.height,
              measured: prev?.measured,
              position: { x: pos.x, y: pos.y },
              data: { view, emit },
              selected: active,
              ariaLabel: card.payload.kind + ' card',
              draggable: !view.editing && !view.endpoint,
              focusable: !view.endpoint,
              selectable: !view.endpoint,
            }
      next.set(id, node)
    }
    cache.current = next
    return Array.from(next.values())
  }, [cards, selected, preview, emit])
  const edges = useMemo<FlowEdge[]>(
    () =>
      lines.map((e) => ({
        id: e.id,
        source: e.sourceId,
        target: e.targetId,
        sourceHandle: e.sourceSide,
        targetHandle: e.targetSide,
        type: 'curve',
        label: e.label,
        data: { direction: e.direction },
      })),
    [lines],
  )
  const change = useCallback<OnNodesChange<FlowNode>>(
    (changes) => {
      const s = latest.current
      const selection = changes.getByType('select')
      if (selection.length) {
        const ids = new Set(s.selected)
        for (const c of selection)
          if (c.selected) ids.add(c.id)
          else ids.delete(c.id)
        emit({ kind: 'selection', ids: [...ids] })
      }
      let end = false
      for (const c of changes.getByType('position')) {
        if (c.position) pending.current.set(c.id, c.position)
        if (!c.dragging) end = true
      }
      if (end && pending.current.size) {
        cancelAnimationFrame(scheduled.current)
        scheduled.current = 0
        emit({
          kind: 'drag',
          positions: resolveDrag().positions,
          phase: 'end',
          at: dragPoint.current,
        })
        dragPoint.current = undefined
        pending.current = new Map()
        setPreview(undefined)
      } else schedule()
      for (const c of changes.getByType('dimensions')) {
        const node = cache.current.get(c.id)
        if (node && c.dimensions) cache.current.set(c.id, { ...node, measured: c.dimensions })
        const v = node?.data.view
        if (c.dimensions && v?.detail === 'full' && !v.endpoint)
          emit({ kind: 'measure', id: c.id, height: c.dimensions.height, card: v.card })
      }
    },
    [emit, resolveDrag, schedule],
  )
  const viewport = useMemo(() => ({ x: camera.tx, y: camera.ty, zoom: camera.zoom }), [camera])
  const move = useCallback(
    ({ x, y, zoom }: Viewport) => {
      const c = latest.current.camera
      if (c.tx !== x || c.ty !== y || c.zoom !== zoom)
        emit({ kind: 'camera', camera: { tx: x, ty: y, zoom } })
    },
    [emit],
  )
  const step = 36 * camera.zoom * 2 ** Math.max(0, Math.ceil(Math.log2(16 / (36 * camera.zoom))))
  return (
    <div
      className={'surface ' + tool}
      style={{
        backgroundSize: step + 'px ' + step + 'px',
        backgroundPosition: camera.tx + 'px ' + camera.ty + 'px',
      }}
      onMouseDownCapture={(e) => {
        if (scene.editingId && (e.target as Element).classList.contains('react-flow__pane'))
          e.preventDefault()
      }}
      onDoubleClick={(e) => {
        if ((e.target as Element).classList.contains('react-flow__pane'))
          emit({ kind: 'blank', double: true, at: { x: e.clientX, y: e.clientY } })
      }}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        viewport={viewport}
        onViewportChange={move}
        onNodesChange={change}
        onNodeDrag={trackDrag}
        onSelectionDrag={trackDrag}
        minZoom={0.02}
        maxZoom={4}
        zoomOnDoubleClick={false}
        onNodeDoubleClick={(_, n) => emit({ kind: 'edit', id: n.id })}
        onPaneClick={(e) =>
          queueMicrotask(() =>
            emit({ kind: 'blank', at: { x: e.clientX, y: e.clientY }, double: false }),
          )
        }
        onEdgeClick={(_, e) => emit({ kind: 'line', id: e.id })}
        connectionMode={ConnectionMode.Loose}
        connectionLineComponent={ConnectionPreview}
        connectionRadius={28}
        onConnectEnd={(e, state) => {
          if (!state.fromNode || !state.fromHandle) return
          const p = 'changedTouches' in e ? e.changedTouches[0] : e
          const at = { x: p.clientX, y: p.clientY }
          const to =
            state.toNode?.id ??
            document
              .elementFromPoint(at.x, at.y)
              ?.closest('[data-card]')
              ?.getAttribute('data-card') ??
            undefined
          emit({
            kind: 'connect',
            at,
            from: state.fromNode.id,
            side: state.fromHandle.id as Side,
            to,
            targetSide: state.toHandle?.id as Side | undefined,
          })
        }}
        nodeDragThreshold={0}
        deleteKeyCode={null}
        multiSelectionKeyCode={multi}
        selectionMode={SelectionMode.Partial}
        onlyRenderVisibleElements={cull}
        proOptions={proOptions}
      />
      {!!preview?.guides.length && (
        <svg
          aria-hidden="true"
          className="snap-guides"
          width="100%"
          height="100%"
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
          stroke="var(--focus)"
        >
          <g transform={`translate(${camera.tx} ${camera.ty}) scale(${camera.zoom})`}>
            {preview.guides.map((guide, i) => (
              <line key={i} {...guide} vectorEffect="non-scaling-stroke" />
            ))}
          </g>
        </svg>
      )}
    </div>
  )
}
export class FlowRenderer implements Renderer {
  root!: Root
  emit!: Emit
  mount(host: HTMLElement, emit: Emit) {
    this.emit = emit
    this.root = createRoot(host)
  }
  present(scene: Scene) {
    this.root.render(<Surface scene={scene} emit={this.emit} />)
  }
  dispose() {
    this.root.unmount()
  }
}
