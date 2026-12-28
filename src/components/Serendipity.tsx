import { memo, useMemo, useRef, useState, type Ref } from 'react'
import { ArrowUpRightIcon, CompassIcon, IntersectIcon, ShuffleIcon } from '@phosphor-icons/react'
import { color, palette, title, type Card } from '../domain/model'
import { discover } from '../domain/serendipity'
import { Content } from '../editor/Content'
import { previewTones } from '../editor/previewPool'
import { combine, reveal, useBoard } from '../state/workspace'
import { Button } from './Controls'

const Preview = memo(function Preview({ card }: { card: Card }) {
  return (
    <div className="discovery-preview" role="group" aria-label={title(card.payload) || 'Image'}>
      <div inert>
        <Content view={{ card, detail: 'full', editing: false }} />
      </div>
    </div>
  )
})

type Props = {
  ref: Ref<HTMLDialogElement>
  source: Card
  held: boolean
  close: () => void
}
export function Serendipity({ ref, source, held, close }: Props) {
  const graph = useBoard((s) => s.graph)
  const [chance] = useState(Math.random)
  const shuffle = useMemo(
    () =>
      discover(
        graph,
        source,
        source.payload.kind === 'image' ? previewTones(source.workspaceId) : undefined,
        chance,
      ),
    [graph, source, chance],
  )
  const [seed, setSeed] = useState(0)
  const results = shuffle(seed)
  const canShuffle = shuffle(seed + 1).some(({ card }, index) => card !== results[index]?.card)
  const [dragging, drag] = useState<Card>()
  const lastWheel = useRef(-Infinity)
  const group = graph.groups[source.groupId ?? '']
  function cycle(step: number) {
    if (!dragging && canShuffle) setSeed((n) => n + step)
  }
  function join(card: Card) {
    close()
    combine(source, card)
  }
  return (
    <dialog
      ref={ref}
      className="serendipity"
      aria-label="Serendipity"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing || e.metaKey || e.ctrlKey || e.altKey) return
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault()
          if (!e.repeat) cycle(e.key === 'ArrowRight' ? 1 : -1)
        }
      }}
      onWheel={(e) => {
        const node = e.currentTarget
        if (node.scrollHeight > node.clientHeight || e.ctrlKey) return
        const delta = e.deltaY || e.deltaX
        if (!delta || e.timeStamp - lastWheel.current < 180) return
        lastWheel.current = e.timeStamp
        cycle(Math.sign(delta))
      }}
    >
      <header className="panel bar">
        <CompassIcon size={18} /> Serendipity
        {canShuffle && (
          <button className="small" onClick={() => cycle(1)} title="Scroll or press ← / →">
            <ShuffleIcon /> Shuffle
          </button>
        )}
        <Button name="Close Serendipity" onClick={close}>
          <kbd>Esc</kbd>
        </Button>
      </header>
      <section
        className={'original card highlight' + (dragging ? ' accepting' : '')}
        style={{ backgroundColor: palette[color(source, group)][1] }}
        aria-label="Original"
        onDragOver={(e) => {
          if (dragging) {
            e.preventDefault()
            e.dataTransfer.dropEffect = 'link'
          }
        }}
        onDrop={(e) => {
          e.preventDefault()
          if (dragging) join(dragging)
        }}
      >
        <div className="row">
          {dragging ? 'Drop to combine' : 'Original'}
          {group && (
            <>
              <span className="dot" style={{ background: palette[group.palette][2] }} />
              <span className="muted truncate">{group.name}</span>
            </>
          )}
        </div>
        <Preview card={source} />
      </section>
      {results.length ? (
        <div className="discoveries" aria-live="polite">
          <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
            {results.map(({ kind }, index) => {
              const x = (100 * (index + 0.5)) / results.length
              return (
                <path
                  key={kind}
                  d={`M50 0 C50 58 ${x} 42 ${x} 100`}
                  vectorEffect="non-scaling-stroke"
                />
              )
            })}
          </svg>
          {results.map(({ kind, reason, card }) => (
            <article
              key={kind}
              className="card"
              style={{ backgroundColor: palette[color(card, graph.groups[card.groupId ?? ''])][1] }}
              aria-label={kind}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'link'
                e.dataTransfer.setData('application/x-card', card.id)
                drag(card)
              }}
              onDragEnd={() => drag(undefined)}
            >
              <h2>{kind}</h2>
              <p className="muted" title={reason}>
                {reason}
              </p>
              <Preview card={card} />
              <div className="row">
                <Button
                  name={'Visit ' + kind}
                  onClick={() => {
                    close()
                    reveal({ table: 'nodes', id: card.id, name: '' })
                  }}
                >
                  <ArrowUpRightIcon />
                </Button>
                <button
                  className="small"
                  aria-label={'Combine with ' + kind}
                  onClick={() => join(card)}
                >
                  <IntersectIcon /> Combine
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <p>No other cards yet. Add another thought to discover a connection.</p>
      )}
      <p className="muted">
        {results.length > 0 && 'Drag a discovery onto the original to combine. '}
        {held ? 'Release S to return.' : 'Press Esc to return.'}
      </p>
    </dialog>
  )
}
