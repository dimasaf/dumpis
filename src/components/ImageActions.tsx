import { useState } from 'react'
import { changePicture, embed, pictures } from '../domain/images'
import { title, type Card, type RichText } from '../domain/model'
import { PhotoView } from '../editor/images'
import { commit, get, makeCard, select } from '../state/workspace'
import { repository } from '../storage/repository'

type Props = { card: Card; close: () => void }

export function ImageActions({ card, close }: Props) {
  const { graph } = get()
  if (card.payload.kind === 'note')
    return pictures(card.payload.doc).map((image, index) => (
      <PictureForm key={index} image={image} card={card} close={close} />
    ))
  const move = (target?: Card) => {
    commit(embed(graph, card, target))
    select([target?.id ?? card.id])
    close()
  }
  const connected = Object.values(graph.edges).some(
    (e) => e.sourceId === card.id || e.targetId === card.id,
  )
  return (
    <>
      <button className="nav" onClick={() => move()}>
        Turn into a new note
      </button>
      {connected && (
        <p className="muted">
          Connections move to the destination note. A line between the two cards will be removed.
        </p>
      )}
      {Object.values(graph.nodes)
        .filter((c) => c.canvasId === card.canvasId && c.payload.kind === 'note')
        .map((c) => (
          <button className="nav" key={c.id} onClick={() => move(c)}>
            <span className="truncate">{title(c.payload).trim() || 'Untitled note'}</span>
          </button>
        ))}
    </>
  )
}

function PictureForm({ card, image, close }: Props & { image: RichText }) {
  const attrs = image.attrs ?? {}
  const id = String(attrs.src)
  const [caption, setCaption] = useState(String(attrs.alt ?? ''))
  const [width, setWidth] = useState(Math.min(card.width - 34, Number(attrs.width) || card.width))
  const [error, setError] = useState(false)
  const save = async (detach: boolean) => {
    let detached: Card | undefined
    if (detach) {
      const asset = await repository.readAsset(card.workspaceId, id).catch(() => undefined)
      if (!asset) return setError(true)
      if (get().panel !== 'images' || get().graph.nodes[card.id] !== card) return
      const at = { x: card.x + card.width + 24, y: card.y }
      detached = makeCard(
        { kind: 'image', assetId: id, caption, ratio: asset.width / asset.height },
        at,
        card.groupId,
      )
      detached.width = Math.max(160, width + 14)
    }
    commit(changePicture(card, image, { ...attrs, alt: caption, width }, detached))
    if (detached) select([detached.id])
    close()
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void save(false)
      }}
    >
      <PhotoView id={id} size={width} alt={caption} />
      <input
        aria-label="Image caption"
        placeholder="Caption (optional)"
        value={caption}
        onChange={(e) => setCaption(e.target.value)}
      />
      <label>
        Image width · {width} px
        <input
          type="range"
          aria-label="Image width"
          min={64}
          max={card.width - 34}
          value={width}
          onChange={(e) => setWidth(e.target.valueAsNumber)}
        />
      </label>
      {error && <p role="alert">Can’t read the original image. The note hasn’t changed.</p>}
      <footer>
        <button type="button" onClick={() => void save(true)}>
          Move to canvas
        </button>
        <button className="save">Save</button>
      </footer>
    </form>
  )
}
