import type { Snapshot } from '../storage/backup'
import { textExport } from './text'
import { visual } from './visual'

export type Format = 'json' | 'markdown' | 'png' | 'svg'
export type ExportJob = {
  job: string
  workspaceId: string
  canvasId: string
  revision: number
  format: Format
  heights: Record<string, number>
  data: Snapshot
}
export type ExportReply = Pick<ExportJob, 'job' | 'workspaceId' | 'revision'> &
  ({ file: Blob } | { error: string })

export function render({ data, canvasId, heights, format }: ExportJob, signal: AbortSignal) {
  signal.throwIfAborted()
  return format === 'json' || format === 'markdown'
    ? textExport(data, format, signal)
    : visual(data, canvasId, heights, format, signal)
}
