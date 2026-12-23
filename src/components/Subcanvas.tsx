import { CaretRightIcon } from '@phosphor-icons/react'
import { canvasPath } from '../domain/portals'
import {
  get,
  navigate,
  packSelection,
  selectedCards,
  unpackSelection,
  useBoard,
} from '../state/workspace'

export function Breadcrumbs() {
  const canvas = useBoard((s) => s.canvas)
  if (!canvas?.parentPortalId) return null
  const path = canvasPath(get().graph, canvas.id)
  return (
    <nav className="panel crumbs" aria-label="Canvas path">
      {path.map((c) =>
        c === canvas ? (
          <span key={c.id} aria-current="page" className="truncate">
            {c.name}
          </span>
        ) : (
          <button className="small" key={c.id} onClick={() => navigate(c.id)}>
            <span className="truncate">{c.name}</span>
            <CaretRightIcon size={14} />
          </button>
        ),
      )}
    </nav>
  )
}
export function SubcanvasForm({ unpack }: { unpack: boolean }) {
  const [card] = selectedCards()
  if (unpack && card?.payload.kind === 'portal')
    return (
      <>
        <p>
          Unpack “{card.payload.title}” here? Its contents and connections will stay on this canvas.
          Direct connections to the portal will keep a text label as their endpoint.
        </p>
        <footer>
          <button className="save" onClick={unpackSelection}>
            Unpack
          </button>
        </footer>
      </>
    )
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        packSelection(String(new FormData(e.currentTarget).get('name')))
      }}
    >
      <input
        name="name"
        aria-label="Subcanvas name"
        placeholder="Subcanvas name"
        required
        pattern=".*\S.*"
        autoFocus
      />
      <footer>
        <span className="muted">A portal will take the selection’s place.</span>
        <button className="save">Move</button>
      </footer>
    </form>
  )
}
