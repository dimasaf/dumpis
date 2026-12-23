import { useEffect, useMemo, useState } from 'react'
import { color, palette } from '../domain/model'
import { bounds, world } from '../geometry'
import { center, fly, get, spatial, useBoard } from '../state/workspace'

import type { Camera } from '../domain/model'
export function Minimap({ overview }: { overview?: Camera }) {
  const width = overview ? innerWidth : 192,
    height = overview ? innerHeight : 128
  const scene = useBoard((s) => s.scene),
    focus = useBoard((s) => s.focus),
    loose = useBoard((s) => s.loose),
    measure = useBoard((s) => s.measure)
  const camera = useBoard((s) => s.camera)
  const [size, resize] = useState(center)
  useEffect(() => {
    const update = () => resize(center())
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  // One path per color, not one component per card. Panning only moves the viewport.
  const map = useMemo(() => {
    const cards = Object.values(scene.nodes).filter(
      (c) => (!focus || focus === c.groupId) && (!loose || !c.groupId),
    )
    if (!cards.length) return
    const boxes = cards.map((c) => spatial.box(c)),
      b = bounds(boxes)
    const scale = overview?.zoom ?? Math.min((width - 16) / b.width, (height - 16) / b.height)
    const left = overview ? -overview.tx / scale : b.x + (b.width - width / scale) / 2,
      top = overview ? -overview.ty / scale : b.y + (b.height - height / scale) / 2
    const paths = palette.map(() => '')
    for (const [i, c] of cards.entries()) {
      const fill = color(c, scene.groups[c.groupId ?? ''])
      const box = boxes[i],
        x = Math.round((c.x - left) * scale),
        y = Math.round((c.y - top) * scale)
      const w = Math.max(1, Math.round(box.width * scale)),
        h = Math.max(1, Math.round(box.height * scale))
      paths[fill] += `M${x} ${y}h${w}v${h}h-${w}Z`
    }
    return {
      scale,
      left,
      top,
      paths: paths.map(
        (path, i) => path && <path key={i} d={path} fill={palette[i][2]} opacity={0.66} />,
      ),
    }
  }, [scene.nodes, scene.groups, measure, focus, loose, overview, width, height])
  if (!map) return <div className="panel minimap muted">No cards to show</div>
  const { left, top, scale } = map,
    origin = world({ x: 0, y: 0 }, camera)
  const x = (origin.x - left) * scale,
    y = (origin.y - top) * scale,
    w = (2 * size.x * scale) / camera.zoom,
    h = (2 * size.y * scale) / camera.zoom
  if (overview)
    return (
      <div className="temporary-overview">
        <svg width={width} height={height}>
          {map.paths}
          <rect
            x={x}
            y={y}
            width={w}
            height={h}
            fill="none"
            stroke="var(--focus)"
            strokeDasharray="4 4"
          />
        </svg>
        <span className="panel">Release Z to zoom here · Esc to cancel</span>
      </div>
    )
  function go(px: number, py: number) {
    const zoom = get().camera.zoom
    fly({ zoom, tx: size.x - (left + px / scale) * zoom, ty: size.y - (top + py / scale) * zoom })
  }
  return (
    <button
      className="panel minimap"
      aria-label="Canvas minimap"
      title="Click to center the view or use arrow keys"
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect()
        go(
          e.detail ? ((e.clientX - rect.left) * width) / rect.width : width / 2,
          e.detail ? ((e.clientY - rect.top) * height) / rect.height : height / 2,
        )
      }}
      onKeyDown={(e) => {
        const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'),
          dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
        if (dx || dy) {
          e.preventDefault()
          e.stopPropagation()
          go(x + w / 2 + dx * 12, y + h / 2 + dy * 12)
        }
      }}
    >
      <svg width={width} height={height} aria-hidden="true">
        {map.paths}
        <rect
          x={x}
          y={y}
          width={Math.max(3, w)}
          height={Math.max(3, h)}
          fill="var(--focus)"
          fillOpacity=".12"
          stroke="var(--focus)"
          strokeWidth="1.5"
        />
      </svg>
    </button>
  )
}
