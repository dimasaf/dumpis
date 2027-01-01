import type { Asset, Canvas, CanvasView, Graph } from '../src/domain/model'
import type { Receipt } from '../src/storage/backup'

export type Account = { id: string; email: string; name: string }
export type WorkspaceInfo = { id: string; revision: number; name: string; updatedAt: string }
export type SyncedAsset = Omit<Asset, 'original' | 'sizes'>
export type SyncSnapshot = {
  rootCanvasId: string
  graph: Omit<Graph, 'canvases'> & { canvases: Record<string, Omit<Canvas, keyof CanvasView>> }
  captures: Receipt[]
  assets: SyncedAsset[]
}
export type Workspace = WorkspaceInfo & { snapshot: SyncSnapshot }
export type Push = { operationId: string; baseRevision: number; snapshot: SyncSnapshot }
