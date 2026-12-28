import 'fake-indexeddb/auto'
import { resolveObjectURL } from 'node:buffer'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { acquirePreview, previewStats, previewTones } from '../editor/previewPool'
import { repository } from '../storage/repository'
import { base } from '../domain/model'

// Node has real Blob URLs but no HTMLImageElement. Encode dimensions in the test blobs.
class TestImage {
  src = ''
  naturalWidth = 0
  naturalHeight = 0
  async decode() {
    const dimensions = await resolveObjectURL(this.src)!.text()
    const [width, height] = dimensions.split('x').map(Number)
    this.naturalWidth = width
    this.naturalHeight = height
  }
  removeAttribute(name: string) {
    if (name === 'src') this.src = ''
  }
}
const signal = new AbortController().signal
const previewBytes = 1024 * 683 * 4
const capacity = Math.floor(previewStats().maxCacheBytes / previewBytes)
beforeAll(async () => {
  vi.stubGlobal('Image', TestImage)
  const original = new Blob(['6000x4000'])
  await repository.table('assets').bulkPut(
    Array.from({ length: capacity + 1 }, (_, i) => ({
      ...base('w', String(i)),
      width: 6000,
      height: 4000,
      original,
      sizes: { 1024: new Blob(['1024x683']) },
      mime: 'image/webp',
      bytes: original.size,
      alt: '',
    })),
  )
})
afterAll(async () => {
  vi.unstubAllGlobals()
  await repository.delete()
})

it('coalesces originals and keeps the URL alive until the last independent release', async () => {
  const controller = new AbortController()
  const cancelled = acquirePreview('w', '0', 'original', controller.signal)
  const a = acquirePreview('w', '0', 'original', signal)
  const b = acquirePreview('w', '0', 'original', signal)
  controller.abort()
  await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' })
  const [first, second] = await Promise.all([a, b])
  expect(previewTones('another-workspace').size).toBe(0)
  expect(first.url).toBe(second.url)
  first.release()
  first.release()
  expect(await resolveObjectURL(second.url)?.text()).toBe('6000x4000')
  second.release()
  expect(resolveObjectURL(first.url)).toBeUndefined()
})

it('recovers every slot when cancelled decodes never settle', async () => {
  const { maxConcurrent, activeObjectUrls } = previewStats()
  const controller = new AbortController()
  const decoding = Promise.withResolvers<void>()
  let started = 0
  const decode = vi.spyOn(TestImage.prototype, 'decode').mockImplementation(() => {
    if (++started === maxConcurrent) decoding.resolve()
    return Promise.race([])
  })
  try {
    const jobs = Array.from({ length: maxConcurrent }, (_, i) =>
      acquirePreview('w', String(i), 'original', controller.signal),
    )
    const settled = Promise.allSettled(jobs)
    await decoding.promise
    const next = acquirePreview('w', 'extra', 'original', signal)
    const result = expect(next).rejects.toThrow('Image not found')
    controller.abort()
    expect((await settled).every((job) => job.status === 'rejected')).toBe(true)
    await result
    expect(previewStats()).toMatchObject({ activeObjectUrls, running: 0, queued: 0 })
  } finally {
    decode.mockRestore()
  }
})
it('drops queued requests on abort without consuming additional read/decode slots', async () => {
  const { maxConcurrent } = previewStats()
  const reads = Array.from({ length: maxConcurrent }, (_, i) =>
    acquirePreview('w', String(i), 'original', signal),
  )
  const controller = new AbortController()
  const extra = acquirePreview('w', 'extra', 'original', controller.signal)
  expect(previewStats()).toMatchObject({ running: maxConcurrent, queued: 1 })
  controller.abort()
  expect(previewStats().queued).toBe(0)
  await expect(extra).rejects.toMatchObject({ name: 'AbortError' })
  for (const result of await Promise.all(reads)) result.release()
})

it('evicts the oldest idle preview by decoded bytes, never a pinned or recently reused URL', async () => {
  const get = (i: number) => acquirePreview('w', String(i), 1024, signal)
  const pinned = await get(0)
  expect(pinned.ratio).toBe(1.5)
  const urls = []
  for (let i = 1; i < capacity; i++) {
    const preview = await get(i)
    urls.push(preview.url)
    preview.release()
  }
  const recent = await get(1)
  expect(recent.url).toBe(urls[0])
  recent.release()
  const extra = await get(capacity)
  expect(previewStats().estimatedCacheBytes).toBe(capacity * previewBytes)
  expect(resolveObjectURL(urls[1])).toBeUndefined()
  expect(resolveObjectURL(recent.url)).toBeDefined()
  expect(resolveObjectURL(pinned.url)).toBeDefined()
  extra.release()
  pinned.release()
  const full = await acquirePreview('w', '0', 'original', signal)
  full.release()
  expect(previewStats()).toMatchObject({ activeObjectUrls: 0, estimatedCacheBytes: 0 })
})
