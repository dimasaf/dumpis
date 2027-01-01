import { useEffect, useRef, useState } from 'react'
import { ArrowBendDownLeftIcon, ImageIcon, XIcon } from '@phosphor-icons/react'
import { base, isWebLink, note, uid, type Card, type Inbox, type Payload } from '../domain/model'
import { Spatial, world } from '../geometry'
import { vacant } from '../geometry/placement'
import { captured, center, get, makeCard, rescue, set, spatial, useBoard } from '../state/workspace'
import {
  blankDraft,
  DraftConflict,
  MissingGroup,
  repository,
  type Draft,
} from '../storage/repository'
import { queue } from '../storage/queue'
import { storeImage } from '../editor/images'
import { Button } from './Controls'
import { SessionBadge } from './SessionBadge'
import { useSession } from '../account/session'

function update(change: Partial<Draft>) {
  const { canvas, draft: old } = get()
  const draft = { ...old, ...change, id: uid() }
  set({ draft })
  queue.enqueue(
    { key: 'draft', write: () => repository.saveDraft(canvas!.workspaceId, draft) },
    150,
  )
}
function destination(draft: Draft): Card | Inbox {
  const { graph, canvas, camera } = get()
  const text = draft.text.trim(),
    photo = draft.image
  const payload: Payload = photo
    ? { kind: 'image', caption: text, assetId: photo.id, ratio: photo.width / photo.height }
    : isWebLink(text)
      ? { kind: 'link', url: text }
      : note(text)
  if (!draft.target) return { ...base(canvas!.workspaceId), table: 'inbox', payload }
  const group = graph.groups[draft.target]
  if (!group) throw new MissingGroup()
  const local = canvas!.id === group.canvasId
  const index = local ? spatial : new Spatial()
  const members: Card[] = []
  for (const c of Object.values(local ? get().scene.nodes : graph.nodes)) {
    if (c.canvasId !== group.canvasId) continue
    if (!local) index.update(c)
    if (c.groupId === group.id) members.push(c)
  }
  const card = makeCard(
    payload,
    world(center(), local ? camera : graph.canvases[group.canvasId].viewport),
    group.id,
  )
  return { ...card, canvasId: group.canvasId, ...vacant(card, index, members) }
}
export function Capture({ close }: { close: () => void }) {
  const mode = useSession((s) => s.mode)
  const groups = Object.values(useBoard((s) => s.graph.groups))
  const draft = useBoard((s) => s.draft),
    { target, text, image } = draft
  const saving = useBoard((s) => s.savingCapture),
    status = useBoard((s) => s.status)
  const [busy, loading] = useState(false),
    [error, report] = useState(''),
    [missing, lost] = useState(false)
  const [suggest, show] = useState(false),
    [index, pick] = useState(0)
  const file = useRef<HTMLInputElement>(null),
    area = useRef<HTMLTextAreaElement>(null),
    upload = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      upload.current?.abort()
      void queue.flush()
    },
    [],
  )
  const query = text.slice(text.lastIndexOf('#') + 1).toLowerCase()
  const matches = suggest ? groups.filter((g) => g.name.toLowerCase().startsWith(query)) : []
  const unavailable = missing || (!!target && !groups.some((g) => g.id === target))
  function choose(target: string, value = text) {
    update({ target, text: value })
    lost(false)
    report('')
    show(false)
    area.current?.focus()
  }
  function accept(id: string) {
    choose(id, text.slice(0, text.lastIndexOf('#')).trimEnd())
  }
  async function attach(f: File) {
    upload.current?.abort()
    const controller = new AbortController()
    upload.current = controller
    loading(true)
    report('')
    try {
      const photo = await storeImage(f, controller.signal)
      const asset = await repository.readAsset(get().canvas!.workspaceId, photo.assetId)
      repository.discard(photo.assetId)
      if (!controller.signal.aborted) update({ image: asset })
    } catch {
      if (!controller.signal.aborted) report('Unable to open this image. Choose another file.')
    } finally {
      if (!controller.signal.aborted) loading(false)
    }
  }
  async function save() {
    if (get().savingCapture || busy || (!image && !text.trim()) || unavailable) return
    set({ savingCapture: true })
    report('')
    try {
      if (queue.error) queue.retry()
      await queue.flush()
      if (queue.error) throw queue.error
      const item = destination(draft)
      if (await repository.capture(draft, item)) captured(item)
      else set({ remote: true })
      set({ draft: blankDraft(), savingCapture: false })
      close()
    } catch (e) {
      set({ savingCapture: false })
      if (e instanceof MissingGroup) lost(true)
      else if (e instanceof DraftConflict)
        report('Another tab changed this draft. Export your copy before reloading.')
      else report('Could not save. Your draft is still here. Check local storage and try again.')
    }
  }
  return (
    <>
      <textarea
        ref={area}
        autoFocus
        readOnly={saving}
        placeholder="Drop a thought…"
        aria-label="Thought"
        value={text}
        onChange={(e) => {
          const value = e.target.value
          update({ text: value })
          show(/(?:^|\s)#[^#\n]*$/.test(value))
          pick(0)
        }}
        onPaste={(e) => {
          const f = e.clipboardData.files[0]
          if (f && !saving) {
            e.preventDefault()
            void attach(f)
          }
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || saving) return
          if (e.key === 'Escape' && suggest) {
            e.preventDefault()
            e.stopPropagation()
            show(false)
          }
          if (matches.length && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
            e.preventDefault()
            pick((index + (e.key === 'ArrowUp' ? -1 : 1) + matches.length) % matches.length)
          }
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            if (matches[index]) accept(matches[index].id)
            else void save()
          }
        }}
      />
      {matches.map((g, i) => (
        <button
          className={'nav ' + (i === index ? 'active' : '')}
          key={g.id}
          onClick={() => accept(g.id)}
        >
          #{g.name}
        </button>
      ))}
      {image && <p className="muted truncate">{image.alt || 'Image attached'}</p>}
      {unavailable && (
        <p role="alert">
          This group is no longer available.{' '}
          <button onClick={() => choose('')}>Use Unplaced</button>
        </p>
      )}
      {(error || status === 'Save failed') && (
        <p role="alert">
          {error || 'Draft not saved.'} <button onClick={rescue}>Export rescue JSON</button>
        </p>
      )}
      <footer>
        <Button
          name={image ? 'Remove image' : 'Attach image'}
          onClick={() => {
            if (!saving) {
              if (image) update({ image: undefined })
              else file.current?.click()
            }
          }}
        >
          {image ? <XIcon /> : <ImageIcon />}
        </Button>
        <input
          type="file"
          hidden
          ref={file}
          accept="image/*"
          onChange={(e) => {
            if (e.target.files?.[0]) void attach(e.target.files[0])
            e.target.value = ''
          }}
        />
        <select
          disabled={saving}
          value={target}
          aria-label="Destination"
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">Unplaced</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              #{g.name}
            </option>
          ))}
        </select>
        <button
          className="save"
          disabled={saving || busy || unavailable || (!text.trim() && !image)}
          onClick={() => void save()}
        >
          {saving
            ? 'Saving…'
            : busy
              ? 'Preparing…'
              : error || status === 'Save failed'
                ? 'Retry'
                : 'Save'}{' '}
          <ArrowBendDownLeftIcon />
        </button>
      </footer>
      {mode === 'guest' && <SessionBadge />}
      {mode === 'account' && (
        <p className="muted mt-2">Unsent drafts stay on this device and are not synced.</p>
      )}
    </>
  )
}
