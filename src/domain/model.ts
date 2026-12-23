export type Point = { x: number; y: number }
export type Box = Point & { width: number; height: number }
export type Camera = { tx: number; ty: number; zoom: number }
export type Side = 'left' | 'right' | 'top' | 'bottom'
export type Direction = 'forward' | 'both' | 'none'
export type RichText = {
  type?: string
  text?: string
  attrs?: Record<string, unknown>
  marks?: { type: string; attrs?: Record<string, unknown> }[]
  content?: RichText[]
}
export type Payload =
  | { kind: 'note'; doc: RichText }
  | { kind: 'text'; value: string }
  | { kind: 'image'; assetId: string; ratio: number; caption: string }
  | { kind: 'link'; url: string; title?: string }
  | { kind: 'portal'; childCanvasId: string; title: string; origin?: Point; formerMainId?: string }
export const palette = [
  ['Graphite', '#323236', '#B5B5BE'],
  ['Warm Sand', '#59483F', '#E8B99D'],
  ['Sage', '#414C42', '#A9C6A8'],
  ['Lavender', '#463F50', '#C6B4DB'],
  ['Dusty Rose', '#533F44', '#DBA1AA'],
  ['Slate Blue', '#394553', '#99B9D4'],
  ['Olive', '#50503E', '#CDC37F'],
  ['Checklist Yellow', '#645331', '#E9CB72'],
] as const
export const groupBlue = 5
const checklistYellow = 7
export const uid = () => crypto.randomUUID()
export type RecordBase = {
  id: string
  workspaceId: string
  rev: number
  createdAt: string
  updatedAt: string
}
export function base(workspaceId: string, id: string = uid()): RecordBase {
  const now = new Date().toISOString()
  return { workspaceId, id, createdAt: now, updatedAt: now, rev: 0 }
}
export type CanvasView = {
  viewport: Camera
  focus?: string
  active?: string
  prior?: Camera
  loose?: boolean
}
export type Canvas = RecordBase &
  CanvasView & { table: 'canvases'; name: string; parentPortalId: string | null }
type Member = RecordBase & { canvasId: string }
export type Card = Member &
  Point & {
    table: 'nodes'
    width: number
    groupId?: string
    colorOverride?: number
    payload: Payload
  }
export type Group = Member & {
  table: 'groups'
  name: string
  palette: number
  mainNodeId: string | null
  order: number
}
export type Line = Member & {
  table: 'edges'
  sourceId: string
  targetId: string
  sourceSide: Side
  targetSide: Side
  direction: Direction
  label?: string
}
export type Inbox = RecordBase & { table: 'inbox'; payload: Payload }
export type Item = Card | Group | Line | Inbox | Canvas
export type Asset = RecordBase & {
  original: Blob
  sizes: Record<number, Blob>
  mime: string
  bytes: number
  width: number
  height: number
  alt: string
}
export type Graph = {
  canvases: Record<string, Canvas>
  nodes: Record<string, Card>
  groups: Record<string, Group>
  edges: Record<string, Line>
  inbox: Record<string, Inbox>
}
export const emptyGraph = (): Graph => ({
  canvases: {},
  nodes: {},
  groups: {},
  edges: {},
  inbox: {},
})
export const note = (value = ''): Payload => ({
  kind: 'note',
  doc: {
    type: 'doc',
    content: [{ type: 'paragraph', content: value ? [{ type: 'text', text: value }] : [] }],
  },
})
export function plain(node: RichText): string {
  if (node.type === 'image') return String(node.attrs?.alt ?? '')
  return (
    node.text ??
    (node.content ?? [])
      .map(plain)
      .join(node.type === 'paragraph' || node.type === 'heading' ? '' : '\n')
  )
}
export function title(p: Payload) {
  switch (p.kind) {
    case 'note':
      return plain(p.doc)
    case 'text':
      return p.value
    case 'image':
      return p.caption
    case 'portal':
      return p.title
    case 'link':
      return p.title || p.url
  }
}
const checklist = new WeakMap<RichText, boolean>()
function hasChecklist(node: RichText): boolean {
  return node.type === 'taskList' || node.content?.some(hasChecklist) === true
}
export function color(card: Card, group?: Group) {
  if (card.colorOverride !== undefined) return card.colorOverride
  if (card.payload.kind === 'note') {
    const { doc } = card.payload
    let contains = checklist.get(doc)
    if (contains === undefined) {
      contains = hasChecklist(doc)
      checklist.set(doc, contains)
    }
    if (contains) return checklistYellow
  }
  return group?.mainNodeId === card.id ? groupBlue : 0
}
export const isWebLink = (url: string) => {
  try {
    return /^https?:\/\//i.test(url) && !!new URL(url).hostname
  } catch {
    return false
  }
}
