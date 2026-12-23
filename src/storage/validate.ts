import {
  isWebLink,
  palette,
  type Graph,
  type Line,
  type Payload,
  type RichText,
} from '../domain/model'

function check(ok: unknown, part: string): asserts ok {
  if (!ok) throw Error(`Invalid ${part} in workspace backup.`)
}

function record(
  value: unknown,
  fields?: readonly string[],
): asserts value is Record<string, unknown> {
  check(value !== null && typeof value === 'object' && !Array.isArray(value), 'record')
  const proto = Object.getPrototypeOf(value)
  check(proto === null || proto === Object.prototype, 'record')
  if (fields) for (const key in value) check(fields.includes(key), 'record field')
}

export const uuid = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(value)
const positive = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0
const index = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const color = (v: unknown): v is number => index(v) && v < palette.length
function timestamp(v: unknown) {
  if (typeof v !== 'string' || !v.endsWith('Z')) return false
  const ms = Date.parse(v)
  return (
    Number.isFinite(ms) &&
    new Date(ms).toISOString() === (v.length === 20 ? v.slice(0, -1) + '.000Z' : v)
  )
}
function camera(view: unknown) {
  record(view, ['tx', 'ty', 'zoom'])
  check(
    Number.isFinite(view.tx) &&
      Number.isFinite(view.ty) &&
      typeof view.zoom === 'number' &&
      view.zoom >= 0.02 &&
      view.zoom <= 4,
    'viewport',
  )
}

const blocks = [
  'paragraph',
  'heading',
  'codeBlock',
  'blockquote',
  'bulletList',
  'orderedList',
  'taskList',
  'image',
]
const inline = ['text', 'hardBreak']
const children: Record<string, string[]> = {
  root: ['doc'],
  doc: blocks,
  blockquote: blocks,
  listItem: blocks,
  paragraph: inline,
  heading: inline,
  codeBlock: ['text'],
  orderedList: ['listItem'],
  bulletList: ['listItem'],
  taskList: ['taskItem'],
  taskItem: ['paragraph'],
}
const markTypes = ['bold', 'italic', 'strike', 'underline', 'code', 'link']
function marks(values: NonNullable<RichText['marks']>) {
  check(Array.isArray(values) && values.length <= markTypes.length, 'text marks')
  const seen = new Set<string>()
  for (const mark of values) {
    record(mark, ['type', 'attrs'])
    check(markTypes.includes(mark.type) && !seen.has(mark.type), 'text mark')
    seen.add(mark.type)
    if (mark.type === 'link') {
      const a = mark.attrs
      record(a, ['href', 'target', 'rel', 'class', 'title'])
      check(
        typeof a.href === 'string' &&
          isWebLink(a.href) &&
          (a.target == null || a.target === '_blank' || a.target === '_self') &&
          (a.rel == null || (typeof a.rel === 'string' && !/(^|\s)opener(\s|$)/i.test(a.rel))) &&
          (a.class == null || typeof a.class === 'string') &&
          (a.title == null || typeof a.title === 'string'),
        'link mark',
      )
    } else if (mark.attrs !== undefined) record(mark.attrs, [])
  }
  check(!seen.has('code') || seen.size === 1, 'code mark')
}

// Validate the persisted Tiptap subset without constructing an editor or a DOM in the ZIP worker.
function rich(node: RichText, assets: ReadonlySet<string>, parent = 'root', depth = 0) {
  record(node, ['type', 'attrs', 'content', 'text', 'marks'])
  const { type, attrs, content = [] } = node
  check(depth < 128 && type && children[parent].includes(type), 'note structure')
  if (type === 'text') check(typeof node.text === 'string' && node.text.length, 'note text')
  else check(node.text === undefined, 'note text')
  if (node.marks !== undefined) {
    check(inline.includes(type) && parent !== 'codeBlock', 'mark placement')
    marks(node.marks)
  }
  if (type === 'image') {
    record(attrs, ['src', 'alt', 'title', 'width', 'height', 'ratio'])
    check(uuid(attrs.src) && assets.has(attrs.src), 'embedded image reference')
    check(
      (attrs.alt == null || typeof attrs.alt === 'string') &&
        (attrs.title == null || typeof attrs.title === 'string') &&
        (attrs.width == null || positive(attrs.width)) &&
        (attrs.height == null || positive(attrs.height)) &&
        (attrs.ratio == null || positive(attrs.ratio)),
      'embedded image',
    )
  } else if (attrs !== undefined) {
    switch (type) {
      case 'heading':
        record(attrs, ['level'])
        check(attrs.level === 1 || attrs.level === 2 || attrs.level === 3, 'heading level')
        break
      case 'taskItem':
        record(attrs, ['checked'])
        check(typeof attrs.checked === 'boolean', 'task status')
        break
      case 'orderedList':
        record(attrs, ['start', 'type'])
        check(
          (attrs.start === undefined || Number.isSafeInteger(attrs.start)) &&
            (attrs.type == null || typeof attrs.type === 'string'),
          'ordered list',
        )
        break
      case 'codeBlock':
        record(attrs, ['language'])
        check(attrs.language == null || typeof attrs.language === 'string', 'code language')
        break
      default:
        record(attrs, [])
    }
  }
  if (!children[type]) return check(node.content === undefined, 'note leaf')
  check(
    Array.isArray(content) &&
      (content.length || type === 'paragraph' || type === 'heading' || type === 'codeBlock'),
    'note content',
  )
  if (type === 'listItem') check(content[0]?.type === 'paragraph', 'list item')
  for (const child of content) rich(child, assets, type, depth + 1)
}

function payload(p: Payload, assets: ReadonlySet<string>) {
  record(p)
  switch (p.kind) {
    case 'note':
      record(p, ['kind', 'doc'])
      return rich(p.doc, assets)
    case 'text':
      record(p, ['kind', 'value'])
      return check(typeof p.value === 'string', 'text')
    case 'link':
      record(p, ['kind', 'url', 'title'])
      return check(
        typeof p.url === 'string' &&
          isWebLink(p.url) &&
          (p.title === undefined || typeof p.title === 'string'),
        'link',
      )
    case 'image':
      record(p, ['kind', 'assetId', 'ratio', 'caption'])
      return check(
        uuid(p.assetId) &&
          assets.has(p.assetId) &&
          positive(p.ratio) &&
          typeof p.caption === 'string',
        'image',
      )
    case 'portal':
      record(p, ['kind', 'childCanvasId', 'title', 'origin', 'formerMainId'])
      check(uuid(p.childCanvasId) && typeof p.title === 'string', 'portal')
      // This is an unpack hint, not a live reference: the former main can be deleted inside the child.
      check(p.formerMainId === undefined || uuid(p.formerMainId), 'former main ID')
      if (p.origin !== undefined) {
        record(p.origin, ['x', 'y'])
        check(Number.isFinite(p.origin.x) && Number.isFinite(p.origin.y), 'portal origin')
      }
      return
    default:
      throw Error('Invalid payload in workspace backup.')
  }
}

const base = ['table', 'id', 'workspaceId', 'rev', 'createdAt', 'updatedAt']
const member = [...base, 'canvasId']
const fields = {
  canvases: [...base, 'name', 'parentPortalId', 'viewport', 'prior', 'focus', 'active', 'loose'],
  nodes: [...member, 'x', 'y', 'width', 'groupId', 'colorOverride', 'payload'],
  groups: [...member, 'name', 'palette', 'order', 'mainNodeId'],
  edges: [...member, 'sourceId', 'targetId', 'sourceSide', 'targetSide', 'direction', 'label'],
  inbox: [...base, 'payload'],
} satisfies Record<keyof Graph, string[]>
const tables = Object.keys(fields) as (keyof Graph)[]
const sides = ['left', 'right', 'top', 'bottom']

export function validateGraph(
  graph: unknown,
  rootCanvasId: string,
  assetIds: ReadonlySet<string>,
): asserts graph is Graph {
  record(graph, tables)
  const ids = new Set<string>()
  for (const table of tables) {
    const rows = graph[table]
    record(rows)
    for (const id in rows) {
      const row = rows[id]
      record(row, fields[table])
      check(
        row.table === table &&
          row.id === id &&
          uuid(id) &&
          uuid(row.workspaceId) &&
          !ids.has(id) &&
          !assetIds.has(id),
        'record ID or table',
      )
      ids.add(id)
      check(
        index(row.rev) && timestamp(row.createdAt) && timestamp(row.updatedAt),
        'record metadata',
      )
    }
  }
  const data = graph as Graph
  const { canvases, nodes, groups, inbox } = data
  check(uuid(rootCanvasId) && canvases[rootCanvasId]?.parentPortalId === null, 'root canvas')
  for (const id in canvases) {
    const c = canvases[id]
    check(
      typeof c.name === 'string' && (c.loose === undefined || typeof c.loose === 'boolean'),
      'canvas',
    )
    camera(c.viewport)
    if (c.prior !== undefined) camera(c.prior)
    for (const group of [c.active, c.focus])
      check(group === undefined || (uuid(group) && groups[group]?.canvasId === id), 'canvas group')
    if (id !== rootCanvasId) {
      check(uuid(c.parentPortalId), 'parent portal')
      const p = nodes[c.parentPortalId]?.payload
      check(p?.kind === 'portal' && p.childCanvasId === id, 'parent portal')
    }
  }
  for (const id in groups) {
    const g = groups[id]
    check(
      uuid(g.canvasId) &&
        canvases[g.canvasId] &&
        typeof g.name === 'string' &&
        color(g.palette) &&
        index(g.order),
      'group',
    )
    check(
      g.mainNodeId === null || (uuid(g.mainNodeId) && nodes[g.mainNodeId]?.groupId === id),
      'main node',
    )
  }
  for (const id in nodes) {
    const n = nodes[id]
    check(
      uuid(n.canvasId) &&
        canvases[n.canvasId] &&
        Number.isFinite(n.x) &&
        Math.abs(n.x) <= Number.MAX_SAFE_INTEGER &&
        Number.isFinite(n.y) &&
        Math.abs(n.y) <= Number.MAX_SAFE_INTEGER &&
        positive(n.width) &&
        n.width <= Number.MAX_SAFE_INTEGER,
      'node placement',
    )
    check(
      n.groupId === undefined || (uuid(n.groupId) && groups[n.groupId]?.canvasId === n.canvasId),
      'node group',
    )
    check(n.colorOverride === undefined || color(n.colorOverride), 'node color')
    payload(n.payload, assetIds)
    if (n.payload.kind === 'portal')
      check(canvases[n.payload.childCanvasId]?.parentPortalId === id, 'child canvas')
  }
  for (const id in inbox) {
    const p = inbox[id].payload
    payload(p, assetIds)
    check(p.kind !== 'portal', 'Inbox portal')
  }
  hierarchy(data, rootCanvasId)
}

// Walk once, even for deeply nested archives. Each non-root canvas has exactly one verified parent.
function hierarchy({ canvases, nodes, edges }: Graph, root: string) {
  type Branch = { children: string[]; crossings: Line[]; active?: string }
  const tree: Record<string, Branch> = {}
  let remaining = 0
  for (const id in canvases) {
    tree[id] = { children: [], crossings: [] }
    remaining++
  }
  for (const id in canvases) {
    const portal = canvases[id].parentPortalId
    if (portal) tree[nodes[portal].canvasId].children.push(id)
  }
  for (const id in edges) {
    const e = edges[id]
    check(
      uuid(e.canvasId) &&
        canvases[e.canvasId] &&
        uuid(e.sourceId) &&
        nodes[e.sourceId] &&
        uuid(e.targetId) &&
        nodes[e.targetId] &&
        e.sourceId !== e.targetId,
      'connection endpoints',
    )
    check(
      sides.includes(e.sourceSide) &&
        sides.includes(e.targetSide) &&
        ['forward', 'both', 'none'].includes(e.direction) &&
        (e.label === undefined || typeof e.label === 'string'),
      'connection',
    )
    const a = nodes[e.sourceId].canvasId,
      b = nodes[e.targetId].canvasId
    if (a === b) check(e.canvasId === a, 'connection canvas')
    else {
      tree[a].crossings.push(e)
      tree[b].crossings.push(e)
    }
  }
  const first = new Map<string, string>()
  const stack = [root]
  while (stack.length) {
    const id = stack[stack.length - 1],
      here = tree[id]
    if (here.active) {
      here.active = undefined
      stack.pop()
      continue
    }
    remaining--
    here.active = id
    const portal = canvases[id].parentPortalId
    if (portal) tree[nodes[portal].canvasId].active = id
    // The nearest common ancestor is active at both endpoints, in different immediate branches.
    for (const e of here.crossings) {
      const branch = tree[e.canvasId].active
      check(branch && first.get(e.id) !== branch, 'connection ancestor')
      first.set(e.id, branch)
    }
    for (const child of here.children) stack.push(child)
  }
  check(remaining === 0, 'canvas hierarchy')
}
