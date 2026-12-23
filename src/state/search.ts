import type { Graph, Item } from '../domain/model'
import type { Command } from '../domain/commands'
import { documentFor, SearchIndex, type SearchHit, type SearchResult } from '../domain/search'

let worker: Worker | undefined
let fallback: SearchIndex | undefined
let building: Promise<void> | undefined
let revision = 0
let pending:
  | {
      job: number
      query: string
      resolve: (hits: SearchHit[]) => void
      reject: (error: unknown) => void
    }
  | undefined
let latest: Graph

function send() {
  if (!pending) return
  const { query, job } = pending
  if (worker) worker.postMessage({ query, job })
  else
    void building?.then(() => {
      if (pending?.job === job && fallback) receive({ job, hits: fallback.find(query) })
    })
}
function receive({ job, hits }: SearchResult) {
  if (pending?.job !== job) return
  pending.resolve(hits)
  pending = undefined
}
function indexItems(items: Item[]) {
  const changes = items.map(documentFor)
  if (worker) worker.postMessage({ changes })
  else for (const change of changes) fallback!.update(change)
}
function localIndex() {
  worker?.terminate()
  worker = undefined
  const index = (fallback = new SearchIndex())
  const rows = [
    ...Object.values(latest.nodes),
    ...Object.values(latest.groups),
    ...Object.values(latest.edges),
    ...Object.values(latest.inbox),
  ]
  building = (async () => {
    for (let i = 0; i < rows.length; i += 200) {
      if (index !== fallback) return
      for (const item of rows.slice(i, i + 200))
        if (latest[item.table][item.id] === item) index.update(documentFor(item))
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
  })()
  send()
}
export function resetSearch(graph: Graph) {
  latest = graph
  worker?.terminate()
  fallback = undefined
  pending?.reject(new DOMException('Workspace changed', 'AbortError'))
  pending = undefined
  if (typeof Worker === 'undefined') return localIndex()
  try {
    worker = new Worker(new URL('../workers/search.ts', import.meta.url), { type: 'module' })
  } catch {
    return localIndex()
  }
  worker.onerror = localIndex
  worker.onmessage = ({ data }: MessageEvent<SearchResult>) => receive(data)
  for (const table of [graph.groups, graph.nodes, graph.edges, graph.inbox])
    indexItems(Object.values(table))
}
export function updateSearch(cmd: Command, graph: Graph) {
  latest = graph
  const changes = []
  for (const { before, after } of cmd) {
    const row = (after ?? before)!
    if (row.table === 'canvases') continue
    if (
      before &&
      after &&
      (('payload' in before && 'payload' in after && before.payload === after.payload) ||
        (before.table === 'groups' && after.table === 'groups' && before.name === after.name) ||
        (before.table === 'edges' && after.table === 'edges' && before.label === after.label))
    )
      continue
    changes.push(after ? documentFor(after) : { id: row.id })
  }
  if (!changes.length) return
  if (worker) worker.postMessage({ changes })
  else for (const change of changes) fallback?.update(change)
  if (pending) {
    pending.job = ++revision
    send()
  }
}
export function search(query: string, signal: AbortSignal) {
  signal.throwIfAborted()
  pending?.reject(new DOMException('Superseded', 'AbortError'))
  const { promise, resolve, reject } = Promise.withResolvers<SearchHit[]>()
  const request = (pending = { query, job: ++revision, resolve, reject })
  signal.addEventListener(
    'abort',
    () => {
      if (pending === request) pending = undefined
      reject(signal.reason)
    },
    { once: true },
  )
  send()
  return promise
}
