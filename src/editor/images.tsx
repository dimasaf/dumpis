import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { base, type Asset } from '../domain/model'
import { get, set, useBoard } from '../state/workspace'
import { repository } from '../storage/repository'
import { derive } from '../workers/image'
import { acquirePreview, previewStats, type Tier } from './previewPool'

if (import.meta.env.MODE === 'benchmark') Object.assign(window, { previewStats })

async function processImage(file: Blob, signal: AbortSignal) {
  signal.throwIfAborted()
  if (typeof Worker === 'undefined') return derive(file)
  const worker = new Worker(new URL('../workers/image.ts', import.meta.url), { type: 'module' })
  const { promise, resolve, reject } =
    Promise.withResolvers<Pick<Asset, 'sizes' | 'width' | 'height'>>()
  const stop = () => reject(signal.reason)
  signal.addEventListener('abort', stop, { once: true })
  try {
    worker.onmessage = (e) => (e.data ? resolve(e.data) : reject(Error('Unsupported image')))
    worker.onerror = reject
    worker.onmessageerror = reject
    worker.postMessage(file)
    return await promise
  } finally {
    signal.removeEventListener('abort', stop)
    worker.terminate()
  }
}

// Originals can be tens of megapixels. Never decode multiple imports in parallel.
let imports = Promise.resolve()
export async function storeImage(file: File, signal: AbortSignal) {
  const workspaceId = get().canvas!.workspaceId
  if (!/^image\/(png|jpeg|gif|webp|avif)$/.test(file.type)) throw Error('Unsupported image')
  const job = imports.then(() => processImage(file, signal))
  imports = job.then(
    () => {},
    () => {},
  )
  set((s) => ({ importing: s.importing + 1 }))
  const meta = await job.finally(() => set((s) => ({ importing: s.importing - 1 })))
  signal.throwIfAborted()
  if (get().canvas?.workspaceId !== workspaceId) throw Error('Workspace changed')
  const asset: Asset = {
    ...base(workspaceId),
    ...meta,
    original: file,
    mime: file.type,
    bytes: file.size,
    alt: file.name,
  }
  repository.stage(asset)
  return {
    kind: 'image' as const,
    caption: '',
    assetId: asset.id,
    ratio: asset.width / asset.height,
  }
}

function usePreview(id: string, tier?: Tier) {
  const [image, setImage] = useState<{ id: string; url: string; ratio: number }>()
  useEffect(() => {
    if (!tier) return
    const controller = new AbortController()
    const { signal } = controller
    let release: (() => void) | undefined
    void acquirePreview(get().canvas!.workspaceId, id, tier, signal).then(
      (lease) => {
        if (signal.aborted) return lease.release()
        release = lease.release
        setImage({ id, url: lease.url, ratio: lease.ratio })
      },
      () => {
        if (!signal.aborted) setImage({ id, url: '', ratio: 1 })
      },
    )
    return () => {
      controller.abort()
      release?.()
      setImage(undefined)
    }
  }, [id, tier])
  return tier && image?.id === id ? image : undefined
}

type PhotoProps = { id: string; size?: number; ratio?: number; alt?: string; inline?: boolean }
export function PhotoView({ id, size, ratio, alt, inline }: PhotoProps) {
  const frame = useRef<HTMLElement>(null)
  const [expanded, expand] = useState(false)
  const [visible, show] = useState(false)
  const [width, measure] = useState(0)
  useEffect(() => {
    const el = frame.current!
    const visibility = new IntersectionObserver(([entry]) => show(entry.isIntersecting))
    const resize = new ResizeObserver(([entry]) => measure(entry.contentRect.width))
    visibility.observe(el)
    resize.observe(el)
    return () => {
      visibility.disconnect()
      resize.disconnect()
    }
  }, [])
  const tier = useBoard((s) => {
    const pixels = (width * s.camera.zoom * devicePixelRatio) / Math.min(1, ratio || 1)
    return pixels <= 128 ? 128 : pixels <= 512 ? 512 : 1024
  })
  const preview = usePreview(id, visible && width ? tier : undefined)
  const full = usePreview(id, expanded ? 'original' : undefined)
  return (
    <figure
      ref={frame}
      className="photo"
      style={{ width: size || undefined }}
      contentEditable={false}
    >
      <div style={{ aspectRatio: ratio || preview?.ratio || 1.5 }}>
        {preview?.url ? (
          <img
            src={preview.url}
            alt={alt || 'Attached reference'}
            draggable={false}
            onDoubleClick={(e) => {
              e.stopPropagation()
              expand(true)
            }}
          />
        ) : (
          preview && <span>Image unavailable</span>
        )}
      </div>
      {inline && alt && <figcaption>{alt}</figcaption>}
      {expanded &&
        createPortal(
          <dialog
            className="preview"
            aria-label="Full size reference"
            ref={(el) => {
              if (el && !el.open) el.showModal()
            }}
            onClose={() => expand(false)}
            onClick={() => expand(false)}
          >
            {full?.url ? (
              <img alt={alt || 'Full size reference'} src={full.url} />
            ) : full ? (
              'Image unavailable'
            ) : (
              'Opening image…'
            )}
          </dialog>,
          document.body,
        )}
    </figure>
  )
}
