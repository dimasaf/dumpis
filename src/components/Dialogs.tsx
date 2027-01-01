import { useLayoutEffect, useRef, useState } from 'react'
import { PlusIcon } from '@phosphor-icons/react'
import { Tidy } from './Tidy'
import { base, groupBlue, title, type Group } from '../domain/model'
import { add, remove, replace } from '../domain/commands'
import { world } from '../geometry'
import { vacant } from '../geometry/placement'
import {
  center,
  commit,
  dissolve,
  erase,
  get,
  makeCard,
  makeLine,
  moveTo,
  open,
  select,
  selectedCards,
  set,
  spatial,
  useBoard,
} from '../state/workspace'
import { Palette } from './Controls'
import { Capture } from './Capture'
import { Backup } from './Backup'
import { Account } from './Account'
import { ImageActions } from './ImageActions'
import { Search } from './Search'
import { Serendipity } from './Serendipity'
import { SubcanvasForm } from './Subcanvas'

function close() {
  if (get().savingCapture || get().restoring) return
  set({ panel: undefined })
  if (location.pathname === '/capture') history.replaceState(null, '', '/')
}
function group() {
  set({ groupEdit: undefined })
  open('group')
}
function GroupForm() {
  const { scene: graph, groupEdit, canvas } = get()
  const old = graph.groups[groupEdit ?? '']
  const cards = old
    ? Object.values(graph.nodes).filter((c) => c.groupId === old.id)
    : selectedCards()
  const [name, rename] = useState(old?.name ?? ''),
    [color, choose] = useState(old?.palette ?? groupBlue)
  const [main, pick] = useState(
    old ? (old.mainNodeId ?? '') : (cards.find((c) => c.payload.kind === 'note')?.id ?? ''),
  )
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!name.trim()) return
        const g: Group = {
          ...(old ?? base(canvas!.workspaceId)),
          table: 'groups',
          canvasId: canvas!.id,
          name: name.trim(),
          palette: color,
          mainNodeId: main || null,
          order:
            old?.order ??
            Object.values(graph.groups).reduce((max, g) => Math.max(max, g.order + 1), 0),
        }
        if (old) commit([replace(old, g)])
        else moveTo(g.id, g)
        close()
      }}
    >
      <input
        autoFocus
        aria-label="Group name"
        placeholder="Group name"
        required
        value={name}
        onChange={(e) => rename(e.target.value)}
      />
      <Palette value={color} choose={choose} />
      {cards.length > 0 && (
        <label>
          Main idea{' '}
          <select value={main} onChange={(e) => pick(e.target.value)}>
            <option value="">None</option>
            {cards.map((c) => (
              <option key={c.id} value={c.id}>
                {title(c.payload).slice(0, 48) || c.payload.kind}
              </option>
            ))}
          </select>
        </label>
      )}
      <footer>
        {old && (
          <button type="button" onClick={() => dissolve(old)}>
            Dissolve group
          </button>
        )}
        <button className="save" disabled={!name.trim()}>
          Save
        </button>
      </footer>
    </form>
  )
}
function LineForm() {
  const { line, graph } = get(),
    edge = graph.edges[line!]
  if (!edge) return null
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        commit([
          replace(edge, {
            ...edge,
            label: String(data.get('label')),
            direction: data.get('direction') as typeof edge.direction,
          }),
        ])
        close()
      }}
    >
      <input
        autoFocus
        aria-label="Connection label"
        name="label"
        placeholder="Label (optional)"
        defaultValue={edge.label}
      />
      <select name="direction" aria-label="Direction" defaultValue={edge.direction}>
        <option value="forward">One-way</option>
        <option value="both">Two-way</option>
        <option value="none">Undirected</option>
      </select>
      <footer>
        <button type="button" onClick={erase}>
          Delete connection
        </button>
        <button className="save">Save</button>
      </footer>
    </form>
  )
}
function InboxPanel() {
  const items = Object.values(useBoard((s) => s.graph.inbox))
  return (
    <>
      <button className="nav" onClick={() => open('capture')}>
        <PlusIcon />
        Quick capture
      </button>
      {!items.length && <p className="muted my-4">No unplaced captures.</p>}
      {items.map((item) => (
        <button
          className="nav"
          key={item.id}
          onClick={() => {
            const card = makeCard(item.payload, world(center(), get().camera))
            Object.assign(card, vacant(card, spatial, []))
            commit([add(card), remove(item)])
            select([card.id])
            set({ loose: false })
            close()
          }}
        >
          <span className="truncate">{title(item.payload) || item.payload.kind}</span>
          <span className="ml-auto muted">Place</span>
        </button>
      ))}
    </>
  )
}
export function Dialogs() {
  const panel = useBoard((s) => s.panel),
    ref = useRef<HTMLDialogElement>(null)
  const { scene: graph, groupEdit } = get()
  useLayoutEffect(() => {
    const node = ref.current
    if (!node || !panel) return
    node.showModal()
    if (typeof panel === 'string')
      node.querySelector<HTMLElement>('input:not([hidden]),textarea')?.focus()
    return () => node.close()
  }, [panel])
  if (!panel) return null
  if (typeof panel === 'object')
    return <Serendipity ref={ref} source={panel.serendipity} held={panel.held} close={close} />
  const names = {
    account: 'Account and sync',
    group: groupEdit ? 'Edit group' : 'Create group',
    pack: 'Move to subcanvas',
    unpack: 'Unpack subcanvas',
    move: 'Move to group',
    search: 'Search',
    capture: 'Quick capture',
    backup: 'Backup and restore',
    line: 'Connection',
    keys: 'Keyboard shortcuts',
    tidy: 'Tidy up',
    connect: 'Connect to…',
    inbox: 'Unplaced',
    images: selectedCards()[0]?.payload.kind === 'image' ? 'Move into note' : 'Manage images',
  }
  const first = selectedCards()[0]
  return (
    <dialog
      key={panel}
      aria-label={names[panel]}
      className={'panel dialog ' + panel}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && e.clientY < e.currentTarget.getBoundingClientRect().top)
          close()
      }}
    >
      <header>
        {names[panel]}
        <button onClick={close}>
          <kbd>Esc</kbd>
        </button>
      </header>
      {panel === 'search' && <Search close={close} />}
      {panel === 'tidy' && <Tidy close={close} />}
      {(panel === 'pack' || panel === 'unpack') && <SubcanvasForm unpack={panel === 'unpack'} />}
      {panel === 'capture' && <Capture close={close} />}
      {panel === 'backup' && <Backup close={close} />}
      {panel === 'account' && <Account />}
      {panel === 'images' && first && <ImageActions card={first} close={close} />}
      {panel === 'inbox' && <InboxPanel />}
      {panel === 'line' && <LineForm />}
      {panel === 'group' && <GroupForm />}
      {panel === 'move' && (
        <>
          <button className="nav" onClick={() => moveTo()}>
            Ungrouped notes
          </button>
          {Object.values(graph.groups).map((g) => (
            <button key={g.id} className="nav" onClick={() => moveTo(g.id)}>
              {g.name}
            </button>
          ))}
          <button className="nav" onClick={group}>
            <PlusIcon />
            New group
          </button>
        </>
      )}
      {panel === 'connect' && (
        <>
          {Object.values(graph.nodes).length === 1 && <p>Create another note to connect.</p>}
          {Object.values(graph.nodes)
            .filter((c) => c !== first)
            .map((c) => (
              <button
                className="nav"
                key={c.id}
                onClick={() => {
                  commit([add(makeLine(first, c))])
                  close()
                }}
              >
                {title(c.payload) || c.payload.kind}
              </button>
            ))}
        </>
      )}
      {panel === 'keys' && (
        <div className="whitespace-pre-line">
          {
            'N   New note\nEnter   Edit selection\nShift + drag   Select cards\nAlt + drag   Bypass snapping\nCtrl / ⌘ + Shift + T   Tidy up selection\nH   Hide or show controls\nM   Toggle minimap\nHold Z   Overview\nHold S   Serendipity on hovered or selected card\n← / → or scroll   Shuffle discoveries\nCtrl / ⌘ + [ or ]   Previous or next view\nShift + 1   Fit all\nF   Fit selection\nCtrl / ⌘ + G   Group selection\nCtrl / ⌘ + K   Search\nCtrl / ⌘ + Shift + Space   Quick capture\nCtrl / ⌘ + Z   Undo\nCtrl / ⌘ + Shift + Z   Redo\nEsc   Close or deselect'
          }
        </div>
      )}
    </dialog>
  )
}
