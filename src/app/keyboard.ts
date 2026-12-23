import { isWebLink } from '../domain/model'
import { storeImage } from '../editor/images'
import { world } from '../geometry'
import {
  beginOverview,
  endOverview,
  cameraStep,
  toggleMinimap,
  toggleControls,
  tidyUp,
  center,
  create,
  duplicate,
  edit,
  erase,
  finish,
  parentCanvas,
  frame,
  get,
  leaveFocus,
  open,
  select,
  selectedCards,
  set,
  toggleSidebar,
  undo,
  zoom,
} from '../state/workspace'
export function shortcuts() {
  let pointer = center()
  const controller = new AbortController()
  function move(e: PointerEvent) {
    pointer = { x: e.clientX, y: e.clientY }
  }
  async function paste(e: ClipboardEvent) {
    if (get().panel || get().editing || !e.clipboardData) return
    const file = e.clipboardData.files[0],
      text = e.clipboardData.getData('text/plain').trim()
    const at = world(pointer, get().camera)
    if (file) {
      e.preventDefault()
      try {
        create(at, await storeImage(file, controller.signal))
      } catch {
        if (!controller.signal.aborted) alert('Unable to store this image.')
      }
    } else if (isWebLink(text)) {
      e.preventDefault()
      create(at, { kind: 'link', url: text })
    }
  }
  function key(e: KeyboardEvent) {
    const s = get(),
      mod = e.metaKey || e.ctrlKey,
      k = e.key.toLowerCase()
    if (e.defaultPrevented || e.isComposing || s.panel || document.querySelector('dialog[open]'))
      return
    if (s.overview) {
      if (k === 'escape') endOverview()
      e.preventDefault()
      return
    }
    if (k === 'escape') {
      if (s.editing) finish()
      else if (s.hidden) set({ hidden: false })
      else if (s.tool !== 'select') set({ tool: 'select' })
      else if (s.selected.size) select([])
      else if (s.focus) leaveFocus()
      else if (s.canvas?.parentPortalId) parentCanvas()
      return
    }
    if (
      s.editing ||
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement
    )
      return
    if (mod && k === 'k') open('search')
    else if (mod && e.shiftKey && k === 't') tidyUp()
    else if (mod && (k === '[' || k === ']')) cameraStep(k === ']')
    else if (mod && k === 'g') {
      set({ groupEdit: undefined })
      open('group')
    } else if (mod && k === '\\') toggleSidebar()
    else if (mod && e.shiftKey && e.code === 'Space') open('capture')
    else if (mod && k === 'z') undo(e.shiftKey)
    else if (mod && k === 'd' && s.selected.size) duplicate()
    else if (mod && k === 'a')
      select(
        Object.values(s.scene.nodes)
          .filter((c) => (!s.focus || s.focus === c.groupId) && (!s.loose || !c.groupId))
          .map((c) => c.id),
      )
    else if (mod) return
    else if (k === 'h') {
      if (!e.repeat) toggleControls()
    } else if (k === 'm') {
      if (!e.repeat) toggleMinimap()
    } else if (k === 'z' && !e.altKey) beginOverview()
    else if (k === 'delete' || k === 'backspace') erase()
    else if (k === 'f2' && s.active) {
      set({ groupEdit: s.active })
      open('group')
    } else if (k === 'n') create(world(center(), s.camera))
    else if (k === 'enter' && s.selected.size === 1 && !(e.target instanceof HTMLButtonElement))
      edit(selectedCards()[0].id)
    else if ((k === 'f' || (e.shiftKey && e.code === 'Digit2')) && s.selected.size)
      frame(selectedCards())
    else if (e.shiftKey && e.code === 'Digit1') frame()
    else if (e.shiftKey && e.code === 'Digit0') zoom(1)
    else if (k === '?') open('keys')
    else return
    e.preventDefault()
  }
  document.addEventListener('keydown', key)
  const { signal } = controller
  window.addEventListener(
    'keyup',
    (e) => {
      if (e.key.toLowerCase() === 'z') endOverview(pointer)
    },
    { signal },
  )
  window.addEventListener('blur', () => endOverview(), { signal })
  window.addEventListener('resize', () => endOverview(), { signal })
  window.addEventListener('pointermove', move)
  document.addEventListener('paste', paste)
  return () => {
    controller.abort()
    document.removeEventListener('keydown', key)
    window.removeEventListener('pointermove', move)
    document.removeEventListener('paste', paste)
  }
}
