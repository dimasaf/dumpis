import { useEffect, useRef, useState } from 'react'
import { canvasPath } from '../domain/portals'
import type { SearchHit } from '../domain/search'
import { search } from '../state/search'
import {
  frame,
  get,
  open,
  reveal,
  set,
  undo,
  cameraStep,
  tidyUp,
  toggleMinimap,
  toggleControls,
} from '../state/workspace'

const actionRows = [
  { name: 'Quick capture', keys: 'Mod + Shift + Space', run: () => open('capture') },
  { name: 'Unplaced', run: () => open('inbox') },
  {
    name: 'Create group',
    keys: 'Mod + G',
    run: () => {
      set({ groupEdit: undefined })
      open('group')
    },
  },
  { name: 'Hide controls', keys: 'H', run: toggleControls },
  { name: 'Undo', keys: 'Mod + Z', run: () => undo() },
  { name: 'Redo', keys: 'Mod + Shift + Z', run: () => undo(true) },
  { name: 'Fit all', keys: 'Shift + 1', run: () => frame() },
  { name: 'Tidy up', keys: 'Mod + Shift + T', run: tidyUp },
  { name: 'Toggle minimap', keys: 'M', run: toggleMinimap },
  { name: 'Previous view', keys: 'Mod + [', run: () => cameraStep() },
  { name: 'Next view', keys: 'Mod + ]', run: () => cameraStep(true) },
  { name: 'Keyboard shortcuts', keys: '?', run: () => open('keys') },
  { name: 'Backup and restore', run: () => open('backup') },
]

type Result = { name: string; run: () => void; path?: string; keys?: string }

function results(q: string, hits: SearchHit[]): Result[] {
  const { graph, hidden } = get()
  const paths = new Map<string, string>()
  const rows: Result[] = hits.map((hit) => {
    const item = graph[hit.table][hit.id]
    let path = 'Unplaced'
    if (item && 'canvasId' in item) {
      if (!paths.has(item.canvasId))
        paths.set(
          item.canvasId,
          canvasPath(graph, item.canvasId)
            .map((c) => c.name)
            .join(' / '),
        )
      path = paths.get(item.canvasId)!
      if (item.table === 'groups') path += ' · Group'
      if (item.table === 'edges') path += ' · Connection'
    }
    return { name: hit.name, path, run: () => reveal(hit) }
  })
  const text = q.trim().toLowerCase()
  const mod = /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'
  const canTidy = get().selected.size > 1
  for (const action of actionRows) {
    if (action.run === tidyUp && !canTidy) continue
    const name = hidden && action.run === toggleControls ? 'Show controls' : action.name
    if (text ? name.toLowerCase().includes(text) : action.keys)
      rows.push({ ...action, name, keys: action.keys?.replace('Mod', mod) })
  }
  return rows
}
export function Search({ close }: { close: () => void }) {
  const [q, query] = useState('')
  const [rows, show] = useState(() => results('', []))
  const [busy, loading] = useState(false)
  const [index, highlight] = useState(0)
  const pending = useRef<AbortController | undefined>(undefined)
  const enter = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => () => pending.current?.abort(), [])
  function choose(row: (typeof rows)[number]) {
    close()
    row.run()
  }
  async function change(value: string) {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    enter.current = false
    query(value)
    highlight(0)
    loading(true)
    try {
      const hits = value.trim() ? await search(value, controller.signal) : []
      if (controller.signal.aborted) return
      const next = results(value, hits)
      show(next)
      loading(false)
      if (enter.current && next.length) choose(next[0])
    } catch (error) {
      if (!controller.signal.aborted) throw error
    }
  }
  return (
    <>
      <input
        ref={input}
        autoFocus
        type="search"
        placeholder="Search"
        aria-label="Search thoughts"
        value={q}
        onChange={(e) => void change(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') {
            // A command may focus a new dialog button before the key's default click.
            e.preventDefault()
            if (busy) enter.current = true
            else if (rows[index]) choose(rows[index])
          } else if (!busy && rows.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault()
            const next = (index + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length
            highlight(next)
            document.getElementById(`hit-${next}`)?.scrollIntoView({ block: 'nearest' })
          }
        }}
      />
      <div className="results" key={q} data-query={busy ? undefined : q} aria-busy={busy}>
        {busy ? (
          'Searching…'
        ) : rows.length ? (
          rows.map((r, i) => (
            <button
              key={i}
              id={`hit-${i}`}
              className={'nav ' + (i === index ? 'active' : '')}
              onClick={() => choose(r)}
            >
              <span className="truncate">{r.name}</span>
              {r.keys ? (
                <kbd className="ml-auto shrink-0">{r.keys}</kbd>
              ) : (
                r.path && <span className="muted truncate ml-auto">{r.path}</span>
              )}
            </button>
          ))
        ) : (
          <>
            No thoughts found.{' '}
            <button
              onClick={() => {
                void change('')
                input.current?.focus()
              }}
            >
              Clear search
            </button>
          </>
        )}
      </div>
    </>
  )
}
