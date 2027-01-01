import { useEffect, useRef, useState } from 'react'
import { ArchiveIcon, ArrowCounterClockwiseIcon, UploadSimpleIcon } from '@phosphor-icons/react'
import { get, set, useBoard } from '../state/workspace'
import { repository } from '../storage/repository'
import { queue } from '../storage/queue'
import { activateBackup, snapshot, type Snapshot } from '../storage/backup'
import { packArchive, unpackArchive } from '../storage/archive'
import { listSnapshots, readSnapshot } from '../storage/snapshots'
import { download, exportContent, useExport } from './ContentExport'
import type { Format } from '../export/content'
import { useSession } from '../account/session'

async function archive(input: Blob | Snapshot, signal: AbortSignal) {
  signal.throwIfAborted()
  if (typeof Worker === 'undefined') {
    return input instanceof Blob ? unpackArchive(input) : packArchive(input)
  }
  const worker = new Worker(new URL('../workers/archive.ts', import.meta.url), { type: 'module' })
  const { promise, resolve, reject } = Promise.withResolvers<Blob | Snapshot>()
  const abort = () => reject(signal.reason)
  signal.addEventListener('abort', abort, { once: true })
  try {
    worker.onmessage = ({ data }) => (data.error ? reject(Error(data.error)) : resolve(data.result))
    worker.onerror = worker.onmessageerror = () => reject(Error('Backup processing failed.'))
    worker.postMessage(input)
    return await promise
  } finally {
    signal.removeEventListener('abort', abort)
    worker.terminate()
  }
}
type LocalCopy = Awaited<ReturnType<typeof listSnapshots>>[number]
export function Backup({ close }: { close: () => void }) {
  const mode = useSession((s) => s.mode)
  const [copies, setCopies] = useState<LocalCopy[]>([])
  const [source, setSource] = useState('')
  const exporting = useExport((s) => !!s.controller)
  const id = get().canvas!.workspaceId
  const file = useRef<HTMLInputElement>(null)
  const [stage, preview] = useState<Snapshot | 'previous'>(),
    [previous, showPrevious] = useState(false)
  const [busy, pending] = useState(''),
    [error, report] = useState('')
  const [controller] = useState(() => new AbortController())
  const importing = useBoard((s) => s.importing)
  const [offline, change] = useState(document.documentElement.dataset.offline)
  useEffect(() => {
    void repository.active(id).then(
      (p) => showPrevious(!!p.previousWorkspaceId),
      () => report('Workspace changed. Reload before restoring.'),
    )
    void queue
      .flush()
      .then(() => listSnapshots(repository, id))
      .then(
        (rows) => setCopies(rows),
        () => report('Could not list local snapshots.'),
      )
    const observer = new MutationObserver(() => change(document.documentElement.dataset.offline))
    observer.observe(document.documentElement, { attributeFilter: ['data-offline'] })
    return () => {
      observer.disconnect()
      controller.abort()
    }
  }, [controller, id])
  async function run(action: 'export' | 'restore' | File | Format | LocalCopy) {
    if (busy || importing) return
    const { signal } = controller
    report('')
    pending(
      action === 'restore'
        ? 'Restoring…'
        : action === 'export'
          ? 'Preparing ZIP…'
          : typeof action === 'string'
            ? 'Reading workspace…'
            : 'Checking backup…',
    )
    try {
      await queue.flush()
      if (queue.error || get().importing) throw Error('Finish pending saves before continuing.')
      signal.throwIfAborted()
      if (action === 'restore') {
        if (!stage) return
        set({ restoring: true })
        useExport.getState().controller?.abort()
        await activateBackup(repository, id, stage === 'previous' ? undefined : stage)
        queue.publish()
        location.reload()
        return
      }
      if (typeof action === 'object' && !(action instanceof File)) {
        const saved = await readSnapshot(repository, id, action.id)
        signal.throwIfAborted()
        setSource(new Date(action.createdAt).toLocaleString())
        preview(saved)
        return
      }
      if (typeof action === 'string' && action !== 'export') {
        const data = await snapshot(repository, id)
        signal.throwIfAborted()
        void exportContent(data, action)
        close()
        return
      }
      const result = await archive(
        action === 'export' ? await snapshot(repository, id) : action,
        signal,
      )
      signal.throwIfAborted()
      if (result instanceof Blob) {
        download(result, 'zip')
      } else {
        setSource('')
        preview(result)
      }
    } catch (e) {
      set({ restoring: false })
      if (!signal.aborted)
        report(e instanceof Error ? e.message : 'Unable to complete the operation.')
    } finally {
      pending('')
    }
  }
  return (
    <div className="grid gap-3">
      {stage ? (
        <>
          {stage === 'previous' ? (
            <p>Return to the workspace you used before the last restore?</p>
          ) : (
            <>
              <p>
                {source && (
                  <>
                    Snapshot from {source}
                    <br />
                  </>
                )}
                {Object.keys(stage.graph.nodes).length} cards ·{' '}
                {Object.keys(stage.graph.edges).length} connections ·{' '}
                {Object.keys(stage.graph.groups).length} groups ·{' '}
                {Object.keys(stage.graph.canvases).length} canvases
              </p>
              <p>
                {Object.keys(stage.graph.inbox).length} unplaced · {stage.assets.length} images
                {stage.draft ? ' · 1 draft' : ''}
              </p>
            </>
          )}
          <p className="muted">
            Restore switches workspaces. You can switch back.
            {mode === 'guest' && ' Both workspaces disappear when you close this tab.'}
            {mode === 'account' &&
              stage !== 'previous' &&
              ' This creates a new private workspace that will upload when sync is enabled.'}
          </p>
          <footer>
            <button disabled={!!busy} onClick={() => preview(undefined)}>
              Cancel
            </button>
            <button className="save" disabled={!!busy} onClick={() => void run('restore')}>
              Restore
            </button>
          </footer>
        </>
      ) : (
        <>
          <p className="muted">
            {offline === 'ready'
              ? 'Available offline.'
              : offline === 'failed'
                ? 'Offline setup failed. Reopen online to retry.'
                : import.meta.env.DEV
                  ? 'Offline setup is available in production builds.'
                  : 'Preparing offline access…'}
          </p>
          <p>
            {mode === 'guest' && 'Guest · Notes disappear when you close this tab. '}
            Save a copy outside this browser. The ZIP includes your notes, original images, unplaced
            captures and any unsent draft. It is not encrypted.
          </p>
          <button
            className="nav"
            disabled={!!busy || !!importing}
            onClick={() => void run('export')}
          >
            <ArchiveIcon />
            Export ZIP
          </button>
          <button
            className="nav"
            disabled={!!busy || !!importing}
            onClick={() => file.current?.click()}
          >
            <UploadSimpleIcon />
            Choose backup…
          </button>
          <input
            hidden
            type="file"
            accept=".zip,application/zip"
            ref={file}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void run(f)
              e.target.value = ''
            }}
          />
          {previous && (
            <button className="nav" disabled={!!busy} onClick={() => preview('previous')}>
              <ArrowCounterClockwiseIcon />
              Return to previous workspace
            </button>
          )}
          <section className="grid gap-2 border-t border-white/10 pt-3">
            <h2>Export content</h2>
            <p className="muted">
              These files cannot restore a workspace. JSON omits image files. Markdown includes
              original attachments. Both include all canvases and unplaced captures, but not your
              draft.
            </p>
            <div className="flex gap-2">
              <button
                className="nav"
                disabled={!!busy || !!importing || exporting}
                onClick={() => void run('json')}
              >
                Export JSON
              </button>
              <button
                className="nav"
                disabled={!!busy || !!importing || exporting}
                onClick={() => void run('markdown')}
              >
                Export Markdown
              </button>
            </div>
            <p className="muted">
              Images show this entire canvas, including cards outside the current view. Text and
              spacing may differ.
            </p>
            <div className="flex gap-2">
              <button
                className="nav"
                disabled={!!busy || !!importing || exporting}
                onClick={() => void run('png')}
              >
                Export PNG
              </button>
              <button
                className="nav"
                disabled={!!busy || !!importing || exporting}
                onClick={() => void run('svg')}
              >
                Export SVG
              </button>
            </div>
          </section>
          <section className="grid gap-2 border-t border-white/10 pt-3">
            <h2>Local snapshots</h2>
            <p className="muted">
              {mode === 'guest'
                ? 'These copies are temporary too. Export a ZIP before closing this tab.'
                : 'Up to seven days with changes. Clearing browser data removes these copies. Save a ZIP elsewhere regularly.'}
            </p>
            {repository.snapshotFailed && (
              <p role="alert">
                Could not save a local snapshot. Check available storage and export a ZIP.
              </p>
            )}
            {!copies.length && <p className="muted">No snapshots yet.</p>}
            {copies.map((copy) => (
              <button
                key={copy.id}
                className="nav"
                disabled={!!busy || !!importing}
                onClick={() => void run(copy)}
              >
                <ArrowCounterClockwiseIcon />
                Review snapshot · {new Date(copy.createdAt).toLocaleString()}
              </button>
            ))}
          </section>
        </>
      )}
      {busy && <p role="status">{busy}</p>}
      {error && <p role="alert">{error} Your workspace has not changed.</p>}
    </div>
  )
}
