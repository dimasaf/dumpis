import { create } from 'zustand'
import { uid } from '../domain/model'
import type { ExportJob, ExportReply, Format } from '../export/content'
import type { Snapshot } from '../storage/backup'
import { repository } from '../storage/repository'
import { get, spatial } from '../state/workspace'

export function download(file: Blob, extension: string) {
  const a = document.createElement('a')
  a.download = `thoughts-${new Date().toISOString().slice(0, 10)}.${extension}`
  a.href = URL.createObjectURL(file)
  try {
    a.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  }
}

async function processExport(input: ExportJob, signal: AbortSignal) {
  const local = async () => (await import('../export/content')).render(input, signal)
  if (
    typeof Worker === 'undefined' ||
    (input.format === 'png' && typeof OffscreenCanvas === 'undefined')
  )
    return local()
  let worker: Worker
  try {
    worker = new Worker(new URL('../workers/content.ts', import.meta.url), { type: 'module' })
  } catch {
    return local()
  }
  const { promise, resolve, reject } = Promise.withResolvers<Blob>()
  const abort = () => reject(signal.reason)
  signal.addEventListener('abort', abort, { once: true })
  try {
    worker.onmessage = ({ data }: MessageEvent<ExportReply>) => {
      if (
        data.job !== input.job ||
        data.workspaceId !== input.workspaceId ||
        data.revision !== input.revision
      )
        return reject(Error('Export did not match this workspace.'))
      if ('error' in data) reject(Error(data.error))
      else resolve(data.file)
    }
    worker.onerror = worker.onmessageerror = () => reject(Error('Could not process the export.'))
    worker.postMessage(input)
    return await promise
  } finally {
    signal.removeEventListener('abort', abort)
    worker.terminate()
  }
}

export const useExport = create<{ controller?: AbortController; error?: string }>(() => ({}))
export async function exportContent(data: Snapshot, format: Format) {
  const canvasId = get().canvas!.id
  const controller = new AbortController()
  useExport.getState().controller?.abort()
  useExport.setState({ controller, error: undefined })
  try {
    const canvas = data.graph.canvases[canvasId]
    if (!canvas) throw Error('This canvas has changed. Reload before exporting.')
    const { workspaceId, rev: revision } = canvas
    // Export the committed copy as of the click, even if editing continues.
    delete data.draft
    data.captures = []
    const heights: Record<string, number> = {}
    if (format === 'png' || format === 'svg')
      for (const [id, height] of spatial.heights)
        if (data.graph.nodes[id]?.canvasId === canvasId) heights[id] = height
    const file = await processExport(
      { job: uid(), workspaceId, canvasId, revision, data, heights, format },
      controller.signal,
    )
    await repository.active(workspaceId)
    controller.signal.throwIfAborted()
    download(file, format === 'markdown' ? 'md.zip' : format)
  } catch (e) {
    if (!controller.signal.aborted)
      useExport.setState({ error: e instanceof Error ? e.message : 'Could not create the export.' })
  } finally {
    if (useExport.getState().controller === controller)
      useExport.setState({ controller: undefined })
  }
}

export function ExportStatus() {
  const { controller, error } = useExport()
  if (!controller && !error) return null
  return (
    <div className="status panel" style={{ bottom: 'max(210px, 28vh)' }}>
      <span role={error ? 'alert' : 'status'}>{error ?? 'Preparing export…'}</span>
      <button
        type="button"
        onClick={() => (controller ? controller.abort() : useExport.setState({ error: undefined }))}
      >
        {controller ? 'Cancel export' : 'Dismiss'}
      </button>
    </div>
  )
}
