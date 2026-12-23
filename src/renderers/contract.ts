import type { Box, Camera, Card, Line, Point, Side } from '../domain/model'
import type { Snap } from '../geometry/snapping'
export type Detail = 'full' | 'summary' | 'title' | 'block' | 'groups'
export type Tool = 'select' | 'note' | 'connect'
export type CardView = {
  id: string
  card: Card
  box: Box
  fill: string
  detail: Detail
  editing: boolean
  highlight: boolean
  endpoint: boolean
  childCount?: number
}
export type Scene = {
  snap: Snap
  camera: Camera
  cards: CardView[]
  lines: Line[]
  selected: ReadonlySet<string>
  tool: Tool
  editingId?: string
  cull: boolean
}
export type Intent =
  | { kind: 'camera'; camera: Camera }
  | { kind: 'drag'; positions: Map<string, Point>; phase: 'move' | 'end' | 'cancel'; at?: Point }
  | { kind: 'measure'; id: string; height: number; card: Card }
  | { kind: 'edit'; id: string }
  | { kind: 'connect'; from: string; side: Side; at: Point; to?: string; targetSide?: Side }
  | { kind: 'selection'; ids: string[] }
  | { kind: 'blank'; at: Point; double: boolean }
  | { kind: 'line'; id: string }
  | { kind: 'resize'; id: string; width: number }
export interface Renderer {
  mount(host: HTMLElement, emit: (event: Intent) => void): void
  present(scene: Scene): void
  dispose(): void
}
