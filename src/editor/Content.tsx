import { memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  EditorContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  type Editor,
  type EditorEvents,
} from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import Image from '@tiptap/extension-image'
import { ArrowUpRightIcon, LinkIcon, TrashIcon } from '@phosphor-icons/react'
import type { CardView } from '../renderers/contract'
import { isWebLink, title, type Card, type RichText } from '../domain/model'
import { finish, updateBody, updateCard } from '../state/workspace'
import { PhotoView, storeImage } from './images'
import { repository } from '../storage/repository'
import { create } from 'zustand'

const LocalImage = Image.extend({
  addAttributes() {
    return { ...this.parent?.(), ratio: { default: null } }
  },
  addInputRules() {
    return []
  },
  parseHTML() {
    return []
  },
  addNodeView() {
    return ReactNodeViewRenderer(({ node, editor, getPos }) => (
      <NodeViewWrapper className="editable-image">
        <PhotoView
          inline
          id={node.attrs.src}
          alt={node.attrs.alt}
          size={node.attrs.width}
          ratio={node.attrs.ratio}
        />
        <button
          type="button"
          className="panel icon remove-image"
          contentEditable={false}
          aria-label="Remove image from note"
          title="Remove image from note"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            const from = getPos()
            if (typeof from === 'number')
              editor
                .chain()
                .focus()
                .setMeta('attachment', true)
                .deleteRange({
                  from,
                  to: from + node.nodeSize,
                })
                .run()
          }}
        >
          <TrashIcon size={16} aria-hidden />
        </button>
      </NodeViewWrapper>
    ))
  },
})
const extensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    link: { openOnClick: false, defaultProtocol: 'https', isAllowedUri: (url) => isWebLink(url) },
    horizontalRule: false,
    trailingNode: false,
  }),
  TaskList,
  TaskItem,
  LocalImage,
]
export const useEditing = create<{
  instance?: Editor
  attach?: (file: File) => void
  tick: number
}>(() => ({ tick: 0 }))
export function link(editor: Editor) {
  const url = window.prompt(
    'Link address (https://…)',
    editor.getAttributes('link').href || 'https://',
  )
  if (url === null) return
  if (!url) editor.chain().focus().extendMarkRange('link').unsetLink().run()
  else if (isWebLink(url))
    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run()
  else alert('Enter an HTTP or HTTPS link.')
}
// Newly inserted nodes stay hidden until the renderer measures their bounds.
function focusWhenVisible(element: HTMLElement) {
  let frame = 0
  function attempt() {
    if (element.isConnected && getComputedStyle(element).visibility === 'visible')
      element.focus({ preventScroll: true })
    else frame = requestAnimationFrame(attempt)
  }
  attempt()
  return () => cancelAnimationFrame(frame)
}
async function attachImage(editor: Editor, file: File, signal: AbortSignal) {
  // Keep the insertion point anchored while the image worker runs.
  let bookmark = editor.state.selection.getBookmark()
  const map = ({ transaction }: EditorEvents['transaction']) => {
    bookmark = bookmark.map(transaction.mapping)
  }
  editor.on('transaction', map)
  try {
    const image = await storeImage(file, signal)
    if (editor.isDestroyed || signal.aborted) {
      repository.discard(image.assetId)
      return
    }
    const { from, to } = bookmark.resolve(editor.state.doc)
    const inserted = editor
      .chain()
      .setMeta('attachment', true)
      .insertContentAt(
        { from, to },
        { type: 'image', attrs: { src: image.assetId, ratio: image.ratio } },
        {
          updateSelection: editor.state.selection.from === from && editor.state.selection.to === to,
        },
      )
      .run()
    if (!inserted) {
      repository.discard(image.assetId)
      alert('Unable to insert this image.')
    }
  } catch {
    if (!signal.aborted) alert('Unable to store this image.')
  } finally {
    editor.off('transaction', map)
  }
}

const RichEditor = memo(
  function RichEditor({ card }: { card: Card }) {
    const [uploads] = useState(() => new AbortController())
    const editor = useEditor({
      extensions,
      content: card.payload.kind === 'note' ? card.payload.doc : undefined,
      shouldRerenderOnTransaction: false,
      onUpdate: ({ editor, transaction }) =>
        updateBody(
          card.id,
          { kind: 'note', doc: editor.getJSON() },
          transaction.getMeta('attachment'),
        ),
      onTransaction: () => useEditing.setState((s) => ({ tick: s.tick + 1 })),
      editorProps: {
        attributes: { 'aria-label': 'Note content', role: 'textbox', 'aria-multiline': 'true' },
        transformPastedHTML: (html) => html.replace(/<img\b[^>]*>/gi, ''),
        handlePaste: (_, event) => {
          const file = event.clipboardData?.files[0]
          if (!file || !editor) return false
          void attachImage(editor, file, uploads.signal)
          return true
        },
        handleKeyDown: (view, event) => {
          if (view.composing || event.isComposing) return false
          if (event.key === 'Escape') {
            event.preventDefault()
            finish()
            return true
          }
          if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && editor) {
            event.preventDefault()
            link(editor)
            return true
          }
          if (
            event.key === ' ' &&
            view.state.selection.$from.parent.textContent === '[]' &&
            editor
          ) {
            event.preventDefault()
            editor
              .chain()
              .deleteRange({ from: view.state.selection.from - 2, to: view.state.selection.from })
              .toggleTaskList()
              .run()
            return true
          }
          return false
        },
      },
    })
    useLayoutEffect(() => {
      if (!editor) return
      useEditing.setState({
        instance: editor,
        attach(file) {
          editor.commands.focus()
          void attachImage(editor, file, uploads.signal)
        },
      })
      editor.commands.setTextSelection(editor.state.doc.content.size - 1)
      const cancel = focusWhenVisible(editor.view.dom)
      return () => {
        cancel()
        uploads.abort()
        useEditing.setState({ instance: undefined, attach: undefined })
      }
    }, [editor, uploads])
    return (
      <EditorContent
        className="nodrag nopan"
        editor={editor}
        onKeyDown={(e) => e.stopPropagation()}
      />
    )
  },
  (a, b) => a.card.id === b.card.id,
)
function Static({ n }: { n: RichText }): ReactNode {
  let body: ReactNode = n.text ?? n.content?.map((child, i) => <Static key={i} n={child} />)
  for (const m of n.marks ?? []) {
    switch (m.type) {
      case 'bold':
        body = <strong>{body}</strong>
        break
      case 'italic':
        body = <em>{body}</em>
        break
      case 'strike':
        body = <s>{body}</s>
        break
      case 'code':
        body = <code>{body}</code>
        break
      case 'underline':
        body = <u>{body}</u>
        break
      case 'link': {
        const href = String(m.attrs?.href)
        if (isWebLink(href))
          body = (
            <a className="nodrag" href={href} target="_blank" rel="noopener noreferrer">
              {body}
            </a>
          )
        break
      }
    }
  }
  switch (n.type) {
    case 'image':
      return (
        <PhotoView
          inline
          id={String(n.attrs?.src)}
          alt={String(n.attrs?.alt ?? '')}
          size={Number(n.attrs?.width)}
          ratio={Number(n.attrs?.ratio)}
        />
      )
    case 'heading':
      return <h2>{body}</h2>
    case 'paragraph':
      return <p>{body || <br />}</p>
    case 'hardBreak':
      return <br />
    case 'codeBlock':
      return <pre>{body}</pre>
    case 'blockquote':
      return <blockquote>{body}</blockquote>
    case 'bulletList':
      return <ul>{body}</ul>
    case 'orderedList':
      return <ol>{body}</ol>
    case 'listItem':
      return <li>{body}</li>
    case 'taskList':
      return <ul data-type="taskList">{body}</ul>
    case 'taskItem':
      return (
        <li>
          <label>
            <input type="checkbox" tabIndex={-1} checked={!!n.attrs?.checked} readOnly />
          </label>
          <div>{body}</div>
        </li>
      )
    default:
      return body
  }
}
function PlainEditor({ card, value }: { card: Card; value: string }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => focusWhenVisible(ref.current!), [])
  useLayoutEffect(() => {
    const el = ref.current!
    el.style.height = '0'
    el.style.height = el.scrollHeight + 'px'
  }, [value])
  return (
    <textarea
      className="nodrag nopan"
      aria-label={card.payload.kind === 'text' ? 'Text label' : 'Image caption'}
      ref={ref}
      autoFocus
      value={value}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) finish()
      }}
      onChange={(e) =>
        updateBody(
          card.id,
          card.payload.kind === 'image'
            ? { ...card.payload, caption: e.target.value }
            : { kind: 'text', value: e.target.value },
        )
      }
    />
  )
}
type ContentView = Pick<CardView, 'card' | 'detail' | 'editing' | 'childCount'>
export const Content = memo(function Content({ view }: { view: ContentView }) {
  const { card, detail, editing } = view,
    p = card.payload
  if (detail === 'block' || detail === 'groups') return null
  if ((detail === 'title' && p.kind !== 'image') || (detail === 'summary' && p.kind === 'note'))
    return <div className="summary">{detail === 'title' ? title(p).split('\n')[0] : title(p)}</div>
  if (p.kind === 'image')
    return (
      <>
        <PhotoView id={p.assetId} ratio={p.ratio} alt={p.caption} />
        {editing ? (
          <PlainEditor card={card} value={p.caption} />
        ) : (
          p.caption && <p className={detail === 'full' ? undefined : 'truncate'}>{p.caption}</p>
        )}
      </>
    )
  if (p.kind === 'link')
    return (
      <a
        href={p.url}
        target="_blank"
        rel="noopener noreferrer"
        className="nodrag flex items-center gap-2"
      >
        <LinkIcon />
        {p.title || new URL(p.url).hostname}
        <ArrowUpRightIcon />
      </a>
    )
  if (p.kind === 'portal')
    return (
      <div className="portal-title">
        <span className="truncate">{p.title}</span>
        <ArrowUpRightIcon />
        <span className="muted">
          {view.childCount} {view.childCount === 1 ? 'item' : 'items'}
        </span>
      </div>
    )
  if (p.kind === 'text')
    return editing ? <PlainEditor card={card} value={p.value} /> : <p>{p.value}</p>
  return editing ? (
    <RichEditor card={card} />
  ) : (
    <div
      onClick={(e) => {
        const target = e.target
        if (!(target instanceof HTMLInputElement)) return
        const index = [...e.currentTarget.querySelectorAll('input')].indexOf(target)
        let i = 0
        const doc = structuredClone(p.doc)
        function toggle(n: RichText) {
          if (n.type === 'taskItem' && i++ === index) n.attrs = { checked: !n.attrs?.checked }
          n.content?.forEach(toggle)
        }
        toggle(doc)
        updateCard(card.id, { payload: { kind: 'note', doc } })
      }}
    >
      <Static n={p.doc} />
    </div>
  )
})
