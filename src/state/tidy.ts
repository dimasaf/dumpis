import { create } from 'zustand'
import { replace } from '../domain/commands'
import { uid } from '../domain/model'
import { layout, type LayoutInput, type LayoutKind, type LayoutResult } from '../geometry/layout'
import { commit, finish, get, selectedCards, spatial, useBoard } from './workspace'

export const useTidy = create<{ working: boolean; error?: string }>(() => ({ working: false }))
let active: AbortController | undefined

export function cancelLayout() {
  active?.abort()
  active = undefined
  useTidy.setState({ working: false, error: undefined })
}

function run(input: LayoutInput, signal: AbortSignal) {
  const { promise, resolve, reject } = Promise.withResolvers<LayoutResult>()
  let worker: Worker | undefined
  function local() {
    worker?.terminate()
    worker = undefined
    setTimeout(() => {
      if (signal.aborted) return
      layout(input, signal).then((positions) => resolve({ ...input, positions }), reject)
    }, 0)
  }
  signal.addEventListener('abort', () => {
    worker?.terminate()
    reject(signal.reason)
  })
  if (typeof Worker === 'undefined') local()
  else {
    try {
      worker = new Worker(new URL('../workers/layout.ts', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }: MessageEvent<LayoutResult>) => resolve(data)
      worker.onerror = local
      worker.onmessageerror = local
      worker.postMessage(input)
    } catch {
      local()
    }
  }
  return promise.finally(() => worker?.terminate())
}

export async function tidy(kind: LayoutKind) {
  cancelLayout()
  finish()
  const { graph, canvas, scene, selected, measure } = get()
  const cards = selectedCards()
  if (!canvas || cards.length < 2) return
  const input: LayoutInput = {
    job: uid(),
    workspaceId: canvas.workspaceId,
    canvasId: canvas.id,
    revision: measure,
    kind,
    boxes: cards.map((card) => spatial.box(card)),
    mains: [],
    links: [],
  }
  if (kind !== 'Grid') {
    const indices = new Map<string, number>()
    cards.forEach((card, index) => {
      indices.set(card.id, index)
      if (card.groupId && scene.groups[card.groupId]?.mainNodeId === card.id)
        input.mains.push(index)
    })
    for (const id in scene.edges) {
      const edge = scene.edges[id]
      const a = indices.get(edge.sourceId)
      const b = indices.get(edge.targetId)
      if (a !== undefined && b !== undefined && a !== b) input.links.push([a, b])
    }
  }
  const controller = (active = new AbortController())
  const { signal } = controller
  // The immutable graph is the content revision. Panning may measure unrelated cards.
  const resized = () =>
    cards.some((card, i) => {
      const height = spatial.heights.get(card.id)
      return height !== undefined && height !== input.boxes[i].height
    })
  const unsubscribe = useBoard.subscribe((state, previous) => {
    if (
      state.graph !== graph ||
      state.canvas !== canvas ||
      state.selected !== selected ||
      state.editing ||
      state.restoring ||
      (state.measure !== previous.measure && resized())
    )
      cancelLayout()
  })
  signal.addEventListener('abort', unsubscribe)
  useTidy.setState({ working: true })
  try {
    const result = await run(input, signal)
    if (signal.aborted) return
    const { positions } = result
    if (
      result.job !== input.job ||
      result.workspaceId !== input.workspaceId ||
      result.canvasId !== input.canvasId ||
      result.revision !== input.revision ||
      resized()
    )
      return
    if (
      positions?.length !== cards.length ||
      positions.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))
    )
      throw Error('Invalid layout')
    unsubscribe()
    commit(
      cards.flatMap((card, i) => {
        const { x, y } = positions[i]
        return card.x === x && card.y === y ? [] : [replace(card, { ...card, x, y })]
      }),
    )
  } catch {
    if (!signal.aborted) useTidy.setState({ error: 'Couldn’t arrange the selection. Try again.' })
  } finally {
    unsubscribe()
    if (active === controller) {
      active = undefined
      useTidy.setState({ working: false })
    }
  }
}
