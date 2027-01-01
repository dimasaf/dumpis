import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import {
  ArrowUpRightIcon,
  ArrowsOutSimpleIcon,
  CheckIcon,
  CodeIcon,
  CompassIcon,
  CopyIcon,
  DotsThreeIcon,
  FolderSimpleIcon,
  FrameCornersIcon,
  ImageIcon,
  LinkIcon,
  ListBulletsIcon,
  ListChecksIcon,
  NoteIcon,
  PencilSimpleIcon,
  SquaresFourIcon,
  TextBIcon,
  TextHIcon,
  TextItalicIcon,
  TextStrikethroughIcon,
  TrashIcon,
} from '@phosphor-icons/react'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  Add01Icon,
  ArrowUpRight01Icon,
  Cursor01Icon,
  Image01Icon,
  MinusSignIcon,
  NoteAddIcon,
  Search01Icon,
} from '@hugeicons/core-free-icons'
import { color, palette } from '../domain/model'
import { pictures } from '../domain/images'
import { screen, world } from '../geometry'
import {
  center,
  tidyUp,
  commit,
  create,
  duplicate,
  edit,
  erase,
  finish,
  frame,
  get,
  leaveFocus,
  open,
  preserveConflict,
  rescue,
  selectedCards,
  set,
  spatial,
  updateCard,
  useBoard,
  zoom,
} from '../state/workspace'
import { link, useEditing } from '../editor/Content'
import { SessionBadge } from './SessionBadge'
import { useSession } from '../account/session'
import { storeImage } from '../editor/images'
import { queue } from '../storage/queue'
import { Breadcrumbs } from './Subcanvas'
import { Minimap } from './Minimap'
import { replace } from '../domain/commands'

export function Button({
  name,
  active,
  children,
  className = '',
  ...props
}: {
  name: string
  active?: boolean
  children: ReactNode
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      title={name}
      aria-label={name}
      aria-pressed={active}
      className={'icon ' + className + (active ? ' active' : '')}
      {...props}
    >
      {children}
    </button>
  )
}
export function Palette({ value, choose }: { value?: number; choose: (value: number) => void }) {
  return (
    <div className="palette flex items-center">
      {palette.map(([label, , tint], i) => (
        <Button key={label} name={label} active={i === value} onClick={() => choose(i)}>
          <span style={{ background: i ? tint : '#323236' }}>
            {value === i && <CheckIcon size={14} weight="bold" />}
          </span>
        </Button>
      ))}
    </div>
  )
}
export function Controls() {
  const minimap = useBoard((s) => s.minimap)
  const tool = useBoard((s) => s.tool),
    focus = useBoard((s) => s.focus),
    scale = useBoard((s) => s.camera.zoom)
  const file = useRef<HTMLInputElement>(null)
  const [uploads] = useState(() => new AbortController())
  useEffect(() => () => uploads.abort(), [uploads])
  const choose = (next: typeof tool) => {
    finish()
    set({ tool: tool === next ? 'select' : next })
  }
  return (
    <>
      <Breadcrumbs />
      {focus && (
        <button className="panel exit" onClick={leaveFocus}>
          <FrameCornersIcon />
          Exit focus <kbd>Esc</kbd>
        </button>
      )}
      <div className="panel bar tools" role="toolbar" aria-label="Canvas tools">
        <Button name="Search" onClick={() => open('search')}>
          <HugeiconsIcon icon={Search01Icon} size={16} aria-hidden />
        </Button>
        <Button name="Select" active={tool === 'select'} onClick={() => choose('select')}>
          <HugeiconsIcon icon={Cursor01Icon} size={16} aria-hidden />
        </Button>
        <Button
          name="New note"
          active={tool === 'note'}
          onClick={(e) => {
            if (!e.detail) create(world(center(), get().camera))
            else choose('note')
          }}
        >
          <HugeiconsIcon icon={NoteAddIcon} size={16} aria-hidden />
        </Button>
        <Button name="Add image" onClick={() => file.current?.click()}>
          <HugeiconsIcon icon={Image01Icon} size={16} aria-hidden />
        </Button>
        <input
          hidden
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
          ref={file}
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f)
              try {
                const p = await storeImage(f, uploads.signal)
                const point = world(center(), get().camera)
                create({ x: point.x - 160, y: point.y - 120 }, p)
              } catch {
                if (!uploads.signal.aborted) alert('Unable to store this image.')
              }
          }}
        />
        <Button name="Connect cards" active={tool === 'connect'} onClick={() => choose('connect')}>
          <HugeiconsIcon icon={ArrowUpRight01Icon} size={16} aria-hidden />
        </Button>
      </div>
      {minimap && <Minimap />}
      <div className="panel bar zoom" onMouseDown={(e) => e.preventDefault()}>
        <Button name="Zoom out" onClick={() => zoom(scale / 1.2)}>
          <HugeiconsIcon icon={MinusSignIcon} size={16} aria-hidden />
        </Button>
        <Button name="Reset zoom" onClick={() => zoom(1)}>
          {Math.round(scale * 100)}%
        </Button>
        <Button name="Zoom in" onClick={() => zoom(scale * 1.2)}>
          <HugeiconsIcon icon={Add01Icon} size={16} aria-hidden />
        </Button>
      </div>
      <CardBar />
    </>
  )
}
function CardBar() {
  const selection = useBoard((s) => s.selected),
    editing = useBoard((s) => s.editing)
  const [colors, show] = useState(false),
    [more, menu] = useState(false)
  const editor = useEditing((s) => s.instance)
  const inlineFile = useRef<HTMLInputElement>(null)
  useEditing((s) => s.tick)
  const camera = useBoard((s) => s.camera)
  const card = useBoard((s) => s.graph.nodes[selection.values().next().value ?? ''])
  const group = useBoard((s) => s.graph.groups[card?.groupId ?? ''])
  useBoard((s) => s.measure)
  useEffect(() => {
    show(false)
    menu(false)
  }, [selection])
  if (!card) return null
  const { x, y } = screen(card, camera),
    width = card.width * camera.zoom,
    height = spatial.box(card).height * camera.zoom
  if (x + width < 0 || y + height < 0 || x > innerWidth || y > innerHeight) return null
  const rich = !!editing && editor && !editor.isDestroyed
  const hasPortal = selectedCards().some((c) => c.payload.kind === 'portal')
  const below = group?.mainNodeId === card.id || y < (colors || more ? 135 : 66)
  const value = color(card, group)
  return (
    <div
      className={'cardbar ' + (below ? 'below' : '')}
      style={{
        left: Math.max(0, Math.min(innerWidth, x + width / 2)),
        top: below ? Math.min(innerHeight - 130, y + height + 12) : y - 12,
      }}
      ref={(el) => {
        if (el) {
          const half = el.offsetWidth / 2 + 10
          el.style.left = Math.max(half, Math.min(innerWidth - half, x + width / 2)) + 'px'
        }
      }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="panel bar">
        {rich ? (
          <>
            <Button
              name="Bold"
              active={editor.isActive('bold')}
              onClick={() => editor.chain().focus().toggleBold().run()}
            >
              <TextBIcon />
            </Button>
            <Button
              name="Italic"
              active={editor.isActive('italic')}
              onClick={() => editor.chain().focus().toggleItalic().run()}
            >
              <TextItalicIcon />
            </Button>
            <Button
              name="Strikethrough"
              active={editor.isActive('strike')}
              onClick={() => editor.chain().focus().toggleStrike().run()}
            >
              <TextStrikethroughIcon />
            </Button>
            <Button
              name="Inline code"
              active={editor.isActive('code')}
              onClick={() => editor.chain().focus().toggleCode().run()}
            >
              <CodeIcon />
            </Button>
            <i />
            <Button
              name="Heading"
              active={editor.isActive('heading')}
              onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
            >
              <TextHIcon />
            </Button>
            <Button
              name="Bullet list"
              active={editor.isActive('bulletList')}
              onClick={() => editor.chain().focus().toggleBulletList().run()}
            >
              <ListBulletsIcon />
            </Button>
            <Button
              name="Checklist"
              active={editor.isActive('taskList')}
              onClick={() => editor.chain().focus().toggleTaskList().run()}
            >
              <ListChecksIcon />
            </Button>
            <Button name="Link" onClick={() => link(editor)}>
              <LinkIcon />
            </Button>
            <Button name="Attach image" onClick={() => inlineFile.current?.click()}>
              <ImageIcon />
            </Button>
            <input
              hidden
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
              ref={inlineFile}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0]
                e.currentTarget.value = ''
                if (file) useEditing.getState().attach?.(file)
              }}
            />
            <i />
          </>
        ) : (
          <>
            {!hasPortal && (
              <Button name="Duplicate" onClick={duplicate}>
                <CopyIcon />
              </Button>
            )}
            {selection.size === 1 && card.payload.kind === 'portal' && (
              <Button name="Open subcanvas" onClick={() => edit(card.id)}>
                <SquaresFourIcon />
              </Button>
            )}
            <Button name="Move to group" onClick={() => open('move')}>
              <FolderSimpleIcon />
            </Button>
            <Button name="Connect to…" onClick={() => open('connect')}>
              <ArrowUpRightIcon />
            </Button>
            {!editing && selection.size === 1 && !hasPortal && (
              <Button
                name="Serendipity"
                aria-keyshortcuts="S"
                onClick={() => open({ serendipity: card, held: false })}
              >
                <CompassIcon />
              </Button>
            )}
          </>
        )}
        {selection.size === 1 && card.payload.kind === 'image' && (
          <>
            <Button name="Edit caption" onClick={() => edit(card.id)}>
              <PencilSimpleIcon />
            </Button>
            <Button name="Move into note…" onClick={() => open('images')}>
              <NoteIcon />
            </Button>
          </>
        )}
        {selection.size === 1 &&
          card.payload.kind === 'note' &&
          pictures(card.payload.doc).length > 0 && (
            <Button name="Manage images" onClick={() => open('images')}>
              <ImageIcon />
            </Button>
          )}
        {selection.size === 1 && card.payload.kind !== 'text' && (
          <Button
            name="Card color"
            onClick={() => {
              show(!colors)
              menu(false)
            }}
          >
            <span className="swatch" style={{ background: palette[value][1] }} />
          </Button>
        )}
        {!rich && (
          <Button
            name="More actions"
            onClick={() => {
              menu(!more)
              show(false)
            }}
          >
            <DotsThreeIcon />
          </Button>
        )}
      </div>
      {colors && (
        <div className="panel bar">
          <Palette
            value={value}
            choose={(colorOverride) => {
              updateCard(card.id, { colorOverride })
              show(false)
            }}
          />
          <button
            className="small"
            onClick={() => {
              updateCard(card.id, { colorOverride: undefined })
              show(false)
            }}
          >
            Reset color
          </button>
        </div>
      )}
      {more && (
        <div className="panel bar">
          <button
            className="small"
            onClick={() => {
              set({ groupEdit: undefined })
              open('group')
            }}
          >
            Create group
          </button>
          {selection.size > 1 && (
            <button
              className="small"
              onClick={() => {
                menu(false)
                tidyUp()
              }}
            >
              Tidy up
            </button>
          )}
          <button className="small" onClick={() => open('pack')}>
            Move to subcanvas
          </button>
          {selection.size === 1 && card.payload.kind === 'portal' && (
            <button className="small" onClick={() => open('unpack')}>
              Unpack
            </button>
          )}
          {selection.size === 1 && group && group.mainNodeId !== card.id && (
            <button
              className="small"
              onClick={() => {
                commit([replace(group, { ...group, mainNodeId: card.id })])
                menu(false)
              }}
            >
              Set as main
            </button>
          )}
          <Button name="Fit selection" onClick={() => frame(selectedCards())}>
            <ArrowsOutSimpleIcon />
          </Button>
          {!hasPortal && (
            <Button name="Delete" onClick={erase}>
              <TrashIcon />
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
export function SaveState() {
  const panel = useBoard((s) => s.panel)
  const mode = useSession((s) => s.mode)
  const status = useBoard((s) => (s.savingCapture ? 'Saving…' : s.status)),
    importing = useBoard((s) => s.importing),
    remote = useBoard((s) => s.remote)
  const [visible, show] = useState(false)
  useEffect(() => {
    if (status !== 'Saved locally') {
      show(true)
      return
    }
    const id = setTimeout(() => show(false), 1400)
    return () => clearTimeout(id)
  }, [status])
  const fail = status === 'Save failed' || status === 'Conflict'
  return (
    <div role="status" className={'status save-status' + (fail || remote ? ' panel' : '')}>
      {fail ? (
        <>
          {status === 'Conflict' ? (
            <>
              Another tab changed this item.{' '}
              <button onClick={preserveConflict}>Save conflict copy</button>
            </>
          ) : (
            <>
              Save failed. <button onClick={() => queue.retry()}>Retry</button>
            </>
          )}
          <button onClick={rescue}>Export rescue JSON</button>
        </>
      ) : importing ? (
        'Preparing image…'
      ) : remote && status === 'Saved locally' ? (
        <>
          Changes in another tab <button onClick={() => location.reload()}>Reload</button>
        </>
      ) : status === 'Saving…' ? (
        status
      ) : visible && mode !== 'account' ? (
        mode === 'guest' ? (
          'Saved in this tab'
        ) : (
          status
        )
      ) : null}
      {!panel && <SessionBadge />}
    </div>
  )
}
