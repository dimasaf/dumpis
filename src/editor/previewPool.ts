import { repository } from '../storage/repository'

export type Tier = 128 | 512 | 1024 | 'original'
type Lease = { url: string; ratio: number; release: () => void }
type Preview = {
  key: string
  workspaceId: string
  id: string
  image: HTMLImageElement
  ratio: number
  bytes: number
  original: boolean
  leases: number
}
type Waiter = {
  resolve: (lease: Lease) => void
  reject: (error: unknown) => void
  detach: () => void
}
type Job = {
  key: string
  workspaceId: string
  id: string
  tier: Tier
  waiters: Set<Waiter>
  cancelDecode?: () => void
}

// 1/128 of an 8 GiB machine. The count also bounds URL overhead for tiny images.
const maxCacheBytes = 64 * 1024 * 1024
const maxEntries = 256
const maxConcurrent = 4
const cache = new Map<string, Preview>()
const idle = new Set<Preview>()
const pending = new Map<string, Job>()
const queue = new Set<Job>()
let estimatedCacheBytes = 0
let activeObjectUrls = 0
let running = 0

export function previewStats() {
  let activeLeases = 0
  for (const preview of cache.values()) activeLeases += preview.leases
  return {
    activeObjectUrls,
    activeLeases,
    estimatedCacheBytes,
    maxCacheBytes,
    maxEntries,
    maxConcurrent,
    running,
    queued: queue.size,
  }
}

/** Read only decoded local previews, with one readback for the entire strip. */
export function previewTones(workspaceId: string): Map<string, number> {
  const tones = new Map<string, number>()
  const images = new Map<string, HTMLImageElement>()
  for (const preview of cache.values()) {
    if (preview.workspaceId === workspaceId) images.set(preview.id, preview.image)
  }
  if (!images.size) return tones

  const size = 8
  const strip = document.createElement('canvas')
  strip.width = size
  strip.height = size * images.size
  const context = strip.getContext('2d')
  if (!context) return tones
  let y = 0
  for (const image of images.values()) {
    try {
      context.drawImage(image, 0, y, size, size)
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== 'InvalidStateError') throw error
    }
    y += size
  }
  let pixels: Uint8ClampedArray
  try {
    pixels = context.getImageData(0, 0, size, strip.height).data
  } catch (error) {
    if (error instanceof DOMException && error.name === 'SecurityError') return tones
    throw error
  }
  let i = 0
  for (const id of images.keys()) {
    let red = 0
    let green = 0
    let blue = 0
    let alpha = 0
    const end = i + size * size * 4
    for (; i < end; i += 4) {
      const weight = pixels[i + 3]
      red += pixels[i] * weight
      green += pixels[i + 1] * weight
      blue += pixels[i + 2] * weight
      alpha += weight
    }
    if (alpha) {
      const rgb =
        (Math.round(red / alpha) << 16) |
        (Math.round(green / alpha) << 8) |
        Math.round(blue / alpha)
      tones.set(id, rgb)
    }
  }
  return tones
}

function revoke(image: HTMLImageElement) {
  URL.revokeObjectURL(image.src)
  image.removeAttribute('src')
  activeObjectUrls--
}
function evict(preview: Preview) {
  idle.delete(preview)
  cache.delete(preview.key)
  estimatedCacheBytes -= preview.bytes
  revoke(preview.image)
}
function trim() {
  for (const preview of idle) {
    if (estimatedCacheBytes <= maxCacheBytes && cache.size <= maxEntries) break
    evict(preview)
  }
}
function lease(preview: Preview): Lease {
  idle.delete(preview)
  preview.leases++
  let released = false
  return {
    url: preview.image.src,
    ratio: preview.ratio,
    release() {
      if (released) return
      released = true
      if (--preview.leases) return
      if (preview.original) return evict(preview)
      idle.add(preview)
      trim()
    },
  }
}

async function load(job: Job) {
  const { key, workspaceId, id, tier, waiters } = job
  let image: HTMLImageElement | undefined
  try {
    const photo = await repository.readAsset(workspaceId, id)
    if (!waiters.size) return
    if (!photo) throw Error('Image not found')
    const derivative = tier === 'original' ? undefined : photo.sizes[tier]
    image = new Image()
    image.src = URL.createObjectURL(derivative ?? photo.original)
    activeObjectUrls++
    // Clearing src during decode can leave Chromium's promise pending and exhaust all slots.
    const cancelled = Promise.withResolvers<void>()
    job.cancelDecode = cancelled.resolve
    await Promise.race([image.decode(), cancelled.promise])
    if (!waiters.size) return
    const preview: Preview = {
      key,
      workspaceId,
      id,
      image,
      ratio: photo.width / photo.height,
      bytes: image.naturalWidth * image.naturalHeight * 4,
      original: !derivative,
      leases: 0,
    }
    cache.set(key, preview)
    image = undefined
    estimatedCacheBytes += preview.bytes
    for (const waiter of waiters) waiter.resolve(lease(preview))
    trim()
  } catch (error) {
    for (const waiter of waiters) waiter.reject(error)
  } finally {
    if (image) revoke(image)
    for (const waiter of waiters) waiter.detach()
    // A new request may already own this key after the last waiter aborted.
    if (pending.get(key) === job) pending.delete(key)
    running--
    pump()
  }
}
function pump() {
  for (const job of queue) {
    if (running >= maxConcurrent) break
    queue.delete(job)
    running++
    void load(job)
  }
}

/** Abort cancels a pending request. Once resolved, the caller owns the lease until release. */
export function acquirePreview(
  workspaceId: string,
  id: string,
  tier: Tier,
  signal: AbortSignal,
): Promise<Lease> {
  if (signal.aborted) return Promise.reject(signal.reason)
  const key = `${workspaceId}:${id}:${tier}`
  const hit = cache.get(key)
  if (hit) return Promise.resolve(lease(hit))
  let job = pending.get(key)
  if (!job) {
    job = { key, workspaceId, id, tier, waiters: new Set() }
    pending.set(key, job)
    queue.add(job)
  }
  const { promise, resolve, reject } = Promise.withResolvers<Lease>()
  const waiter = { resolve, reject, detach: () => signal.removeEventListener('abort', abort) }
  const abort = () => {
    job.waiters.delete(waiter)
    if (!job.waiters.size) {
      pending.delete(key)
      queue.delete(job)
      job.cancelDecode?.()
    }
    reject(signal.reason)
  }
  signal.addEventListener('abort', abort, { once: true })
  job.waiters.add(waiter)
  pump()
  return promise
}
