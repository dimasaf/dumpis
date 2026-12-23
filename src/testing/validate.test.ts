import { expect, it } from 'vitest'
import { add, apply } from '../domain/commands'
import {
  base,
  emptyGraph,
  note,
  palette,
  plain,
  uid,
  type Canvas,
  type Card,
  type Graph,
  type Group,
  type Inbox,
  type Line,
  type Payload,
  type RichText,
} from '../domain/model'
import { canvasScene } from '../domain/portals'
import { validateGraph } from '../storage/validate'

const workspace = uid(),
  photo = uid(),
  assets = new Set<string>([photo])
const root: Canvas = {
  ...base(workspace),
  table: 'canvases',
  name: 'All thoughts',
  parentPortalId: null,
  viewport: { tx: 12, ty: -4, zoom: 0.5 },
}
function node(canvas: Canvas, payload: Payload): Card {
  return {
    ...base(workspace),
    table: 'nodes',
    canvasId: canvas.id,
    x: -1.5,
    y: 70,
    width: 240,
    payload,
  }
}
function branch(parent: Canvas) {
  const id = uid()
  const portal = node(parent, {
    kind: 'portal',
    childCanvasId: id,
    title: 'Music',
    origin: { x: 0, y: 20 },
    formerMainId: uid(),
  })
  return { portal, child: { ...root, id, parentPortalId: portal.id } }
}
const left = branch(root),
  right = branch(root),
  deep = branch(left.child)
const link = {
  type: 'link',
  attrs: {
    href: 'https://example.com/',
    target: '_blank',
    rel: 'noopener noreferrer nofollow',
    class: null,
    title: null,
  },
}
const text = { type: 'text', text: 'Radio', marks: [link, { type: 'bold' }] }
const paragraph = { type: 'paragraph', content: [text, { type: 'hardBreak' }] }
const image = {
  type: 'image',
  attrs: { src: photo, alt: 'Dial', width: 192, height: null, title: null, ratio: 1.5 },
}
const a = node(deep.child, {
  kind: 'note',
  doc: {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [text] },
      {
        type: 'taskList',
        content: [{ type: 'taskItem', attrs: { checked: false }, content: [paragraph] }],
      },
      {
        type: 'orderedList',
        attrs: { start: 1, type: null },
        content: [{ type: 'listItem', content: [paragraph] }],
      },
      { type: 'codeBlock', attrs: { language: null } },
      { type: 'blockquote', content: [image] },
      { type: 'paragraph' },
    ],
  },
})
const b = node(left.child, { kind: 'image', assetId: photo, caption: '', ratio: 1.5 })
const c = node(right.child, { kind: 'link', url: 'http://example.org' })
const group: Group = {
  ...base(workspace),
  table: 'groups',
  canvasId: a.canvasId,
  name: 'Ideas',
  order: 0,
  palette: 6,
  mainNodeId: a.id,
}
a.groupId = group.id
a.colorOverride = 0
const ab: Line = {
  ...base(workspace),
  table: 'edges',
  canvasId: b.canvasId,
  sourceId: a.id,
  targetId: b.id,
  sourceSide: 'right',
  targetSide: 'top',
  direction: 'both',
  label: 'related',
}
const ac: Line = { ...ab, id: uid(), targetId: c.id, canvasId: root.id }
const item: Inbox = { ...base(uid()), table: 'inbox', payload: note() }
const graph = apply(
  emptyGraph(),
  [
    root,
    left.portal,
    left.child,
    right.portal,
    right.child,
    deep.portal,
    { ...deep.child, active: group.id, focus: group.id, prior: root.viewport, loose: false },
    a,
    b,
    c,
    group,
    ab,
    ac,
    item,
  ].map(add),
)

it('accepts serialized editor content and projects nested and sibling endpoints without moving them', () => {
  const restored: unknown = JSON.parse(JSON.stringify(graph))
  validateGraph(restored, root.id, assets)
  expect(canvasScene(restored, root.id).edges[ac.id]).toMatchObject({
    sourceId: left.portal.id,
    targetId: right.portal.id,
  })
  expect(canvasScene(restored, left.child.id).edges[ab.id]).toMatchObject({
    sourceId: deep.portal.id,
    targetId: b.id,
  })
  const p = restored.nodes[restored.edges[ab.id].sourceId].payload
  expect(p.kind === 'note' && plain(p.doc)).toContain('Dial')
})

const corrupt: Record<string, (g: Graph) => void> = {
  'missing table': (g) => Object.assign(g, { inbox: undefined }),
  'array table': (g) => Object.assign(g, { inbox: [] }),
  'prototype key': (g) =>
    Object.defineProperty(g.nodes, '__proto__', { enumerable: true, value: a }),
  'unknown field': (g) => Object.assign(g.nodes[a.id], { url: 'blob:temporary' }),
  'wrong table': (g) => Object.assign(g.nodes[a.id], { table: 'edges' }),
  'mismatched ID': (g) => {
    g.nodes[a.id].id = uid()
  },
  'non-UUID key': (g) => {
    g.inbox.bad = { ...item, id: 'bad' }
  },
  'duplicate ID across tables': (g) => {
    g.inbox[a.id] = { ...item, id: a.id }
  },
  'negative revision': (g) => {
    g.nodes[a.id].rev = -1
  },
  'invalid date': (g) => {
    g.nodes[a.id].createdAt = '2026-02-30T00:00:00.000Z'
  },
  'nonfinite position': (g) => {
    g.nodes[a.id].x = Infinity
  },
  'zero width': (g) => {
    g.nodes[a.id].width = 0
  },
  'invalid camera': (g) => {
    g.canvases[root.id].viewport.zoom = 0
  },
  'invalid override': (g) => {
    g.nodes[a.id].colorOverride = palette.length
  },
  'fractional palette': (g) => {
    g.groups[group.id].palette = 1.5
  },
  'main outside group': (g) => {
    g.groups[group.id].mainNodeId = b.id
  },
  'group on another canvas': (g) => {
    g.nodes[c.id].groupId = group.id
  },
  'second root': (g) => {
    g.canvases[right.child.id].parentPortalId = null
  },
  'portal without backlink': (g) => {
    g.nodes[b.id].payload = left.portal.payload
  },
  'parent without portal': (g) => {
    g.nodes[left.portal.id].payload = note()
  },
  'disconnected portal cycle': (g) => {
    g.nodes[left.portal.id].canvasId = deep.child.id
  },
  'dangling endpoint': (g) => {
    g.edges[ab.id].sourceId = uid()
  },
  'self connection': (g) => {
    g.edges[ab.id].sourceId = b.id
  },
  'ancestor too high': (g) => {
    g.edges[ab.id].canvasId = root.id
  },
  'ancestor on one side only': (g) => {
    g.edges[ac.id].canvasId = left.child.id
  },
  'invalid side': (g) => Object.assign(g.edges[ac.id], { sourceSide: 'middle' }),
  'missing standalone image': (g) => Object.assign(g.nodes[b.id].payload, { assetId: uid() }),
  'invalid image ratio': (g) => Object.assign(g.nodes[b.id].payload, { ratio: 0 }),
  'Inbox portal': (g) => {
    g.inbox[item.id].payload = left.portal.payload
  },
  'unsafe Inbox link': (g) => {
    g.inbox[item.id].payload = { kind: 'link', url: 'javascript:alert(1)' }
  },
}
it.each(Object.entries(corrupt))('rejects %s', (_, mutate) => {
  const copy = structuredClone(graph)
  mutate(copy)
  expect(() => validateGraph(copy, root.id, assets)).toThrow(/invalid/i)
})

const invalidBlocks: RichText[] = [
  text,
  { type: 'taskList', content: [paragraph] },
  { type: 'paragraph', content: [image] },
  { type: 'heading', attrs: { level: 7 } },
  { type: 'codeBlock', content: [text] },
  { type: 'blockquote', content: [] },
  { type: 'script' },
  { type: 'image', attrs: { src: uid() } },
  { type: 'image', attrs: { src: 'https://example.org/image.png' } },
  { ...image, attrs: { ...image.attrs, onerror: 'alert(1)' } },
  ...[
    { type: 'text', text: '' },
    { type: 'text', text: 'missing', content: [text] },
    { ...text, marks: [link, link] },
    { ...text, marks: [{ type: 'unknown' }] },
    { ...text, marks: [{ type: 'link', attrs: { href: 'data:text/html,example' } }] },
    { ...text, marks: [{ type: 'link', attrs: { ...link.attrs, onclick: 'alert(1)' } }] },
  ].map((child) => ({ type: 'paragraph', content: [child] })),
]
it.each(invalidBlocks)('rejects malformed or unsafe rich text: %j', (block) => {
  const copy = structuredClone(graph)
  copy.inbox[item.id].payload = { kind: 'note', doc: { type: 'doc', content: [block] } }
  expect(() => validateGraph(copy, root.id, assets)).toThrow(/invalid/i)
})
