import { HugeiconsIcon } from '@hugeicons/react'
import {
  Add01Icon,
  Archive01Icon,
  ArrowDown01Icon,
  ArrowUp01Icon,
  CircleIcon,
  FlashIcon,
  InboxIcon,
  LayoutGridIcon,
  MoreHorizontalIcon,
} from '@hugeicons/core-free-icons'
import { useMemo } from 'react'
import { motion } from 'motion/react'
import { screen } from '../geometry'
import { palette, type Card } from '../domain/model'
import {
  focusGroup,
  reorder,
  rootView,
  open,
  set,
  toggleSidebar,
  useBoard,
} from '../state/workspace'
import { Button } from './Controls'

const groupDragType = 'application/x-dumpis-group'

export function Sidebar() {
  const groups = useBoard((s) => s.scene.groups),
    nested = useBoard((s) => !!s.canvas?.parentPortalId),
    active = useBoard((s) => s.active),
    loose = useBoard((s) => s.loose),
    count = useBoard((s) => Object.keys(s.graph.inbox).length)
  const expanded = useBoard((s) => s.sidebar && s.panel !== 'capture')
  const ordered = useMemo(() => Object.values(groups).sort((a, b) => a.order - b.order), [groups])
  const edit = (groupEdit?: string) => {
    set({ groupEdit })
    open('group')
  }
  return (
    <motion.aside
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.15 }}
      className={'side' + (!expanded ? ' collapsed' : '')}
    >
      <div className="panel bar sidebar-dock">
        <Button name={expanded ? 'Collapse sidebar' : 'Expand sidebar'} onClick={toggleSidebar}>
          <HugeiconsIcon icon={expanded ? ArrowDown01Icon : ArrowUp01Icon} size={16} aria-hidden />
        </Button>
        {!expanded && (
          <Button name="Quick capture" onClick={() => open('capture')}>
            <HugeiconsIcon icon={FlashIcon} size={16} aria-hidden />
          </Button>
        )}
      </div>
      {expanded && (
        <div className="panel sidebar-sections">
          <button
            className={'nav ' + (!nested && !loose && !active ? 'active' : '')}
            onClick={() => rootView()}
          >
            <HugeiconsIcon icon={LayoutGridIcon} size={16} aria-hidden />
            All thoughts
          </button>
          <div className="row">
            <button className="nav" onClick={() => open('inbox')}>
              <HugeiconsIcon icon={InboxIcon} size={16} aria-hidden />
              Unplaced {count > 0 && <span className="ml-auto">{count}</span>}
            </button>
            <Button name="Quick capture" className="reveal" onClick={() => open('capture')}>
              <HugeiconsIcon icon={FlashIcon} size={16} aria-hidden />
            </Button>
          </div>
          <div className="row">
            <button
              className={'nav ' + (loose ? 'active' : '')}
              data-drop-group={nested ? undefined : ''}
              onClick={() => rootView(true)}
            >
              <HugeiconsIcon icon={CircleIcon} size={16} aria-hidden />
              Ungrouped notes
            </button>
            <Button name="Backup and restore" onClick={() => open('backup')}>
              <HugeiconsIcon icon={Archive01Icon} size={16} aria-hidden />
            </Button>
          </div>
          <div className="divider" />
          <div className="row ideas">
            Ideas
            <Button name="Create group" onClick={() => edit()}>
              <HugeiconsIcon icon={Add01Icon} size={16} aria-hidden />
            </Button>
          </div>
          <div className="group-list">
            {ordered.map((g, index) => (
              <div
                key={g.id}
                className={'row ' + (active === g.id ? 'active' : '')}
                draggable
                data-drop-group={g.id}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData(groupDragType, g.id)
                }}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes(groupDragType)) e.preventDefault()
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  reorder(e.dataTransfer.getData(groupDragType), index)
                }}
                onMouseEnter={() => set({ hover: g.id })}
                onMouseLeave={() => set({ hover: undefined })}
                onContextMenu={(e) => {
                  e.preventDefault()
                  edit(g.id)
                }}
              >
                <button
                  className="nav"
                  aria-pressed={active === g.id}
                  title="Click to frame, double-click to focus. Alt + ↑ / ↓ to reorder."
                  onClick={(e) => focusGroup(g.id, e.detail === 2)}
                  onKeyDown={(e) => {
                    if (e.key === 'F2') {
                      e.preventDefault()
                      edit(g.id)
                    }
                    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                      e.preventDefault()
                      reorder(g.id, index + (e.key === 'ArrowUp' ? -1 : 1))
                    }
                  }}
                >
                  <span className="dot" style={{ background: palette[g.palette][2] }} />
                  <span className="truncate">{g.name}</span>
                </button>
                <Button name={'Edit ' + g.name} className="reveal" onClick={() => edit(g.id)}>
                  <HugeiconsIcon icon={MoreHorizontalIcon} size={16} aria-hidden />
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}
    </motion.aside>
  )
}
export function Labels() {
  const graph = useBoard((s) => s.scene),
    camera = useBoard((s) => s.camera),
    focus = useBoard((s) => s.focus),
    loose = useBoard((s) => s.loose)
  const overview = camera.zoom < 0.1
  const totals = useMemo(() => {
    if (!overview) return
    const buckets = new Map<string, { cards: number; connections: number }>()
    const bucket = (id: string) => graph.nodes[id].groupId ?? ''
    for (const id in graph.nodes) {
      const key = bucket(id)
      if ((focus && key !== focus) || (loose && key)) continue
      const count = buckets.get(key) ?? { cards: 0, connections: 0 }
      count.cards++
      buckets.set(key, count)
    }
    for (const id in graph.edges) {
      const edge = graph.edges[id]
      const a = buckets.get(bucket(edge.sourceId))
      const b = buckets.get(bucket(edge.targetId))
      if (a && b) {
        a.connections++
        if (a !== b) b.connections++
      }
    }
    return buckets
  }, [overview, graph, focus, loose])
  const labels = useMemo(() => {
    const groups = Object.values(graph.groups)
    if (overview || loose || !groups.length) return []
    const first = new Map<string, Card>()
    if (groups.some((g) => !g.mainNodeId))
      for (const card of Object.values(graph.nodes)) {
        if (card.groupId && !first.has(card.groupId)) first.set(card.groupId, card)
      }
    return groups.flatMap((g) => {
      const anchor = g.mainNodeId ? graph.nodes[g.mainNodeId] : first.get(g.id)
      return anchor ? [{ g, anchor }] : []
    })
  }, [graph.groups, graph.nodes, overview, loose])
  if (totals?.size)
    return (
      <div className="overview panel" aria-label="Canvas overview">
        {[...totals].map(([key, total]) => (
          <div className="row" key={key}>
            <span
              className="dot"
              style={{ background: palette[graph.groups[key]?.palette ?? 0][2] }}
            />
            <span className="truncate">{graph.groups[key]?.name ?? 'Ungrouped'}</span>
            <span>
              {total.cards} cards · {total.connections} connections
            </span>
          </div>
        ))}
      </div>
    )
  return labels.map(({ g, anchor }) => {
    if (focus && focus !== g.id) return null
    const point = screen(anchor, camera)
    if (point.y < 6 || point.y > innerHeight + 34 || point.x < -120 || point.x > innerWidth)
      return null
    return (
      <button
        key={g.id}
        className="group-label"
        style={{ left: point.x, top: point.y - 4 }}
        onClick={(e) => focusGroup(g.id, e.detail === 2)}
      >
        <span className="dot" style={{ background: palette[g.palette][2] }} />
        <span className="truncate" title={g.name}>
          {g.name}
        </span>
      </button>
    )
  })
}
