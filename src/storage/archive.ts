import { unzipSync, zipSync } from 'fflate'
import { assetIds } from '../domain/images'
import type { Asset, Graph } from '../domain/model'
import { derive } from '../workers/image'
import { uuid, validateGraph } from './validate'
import type { Receipt, Snapshot } from './backup'

const maximum = 256 * 1024 * 1024
const jsonLimit = 32 * 1024 * 1024
const types: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
}
const options = { level: 0 as const, mtime: new Date(2000, 0, 1) }
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
const decode = (bytes: Uint8Array) =>
  JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
function check(valid: unknown): asserts valid {
  if (!valid) throw Error('Invalid or incomplete backup. Nothing was changed.')
}
function limit(bytes: number, max = maximum) {
  if (bytes > max) throw Error('Backup exceeds the limit (256 MiB total, 32 MiB JSON).')
}
type Metadata = Omit<Asset, 'sizes' | 'original'>
type Contents = {
  graph: Graph
  lastCanvasId: string
  assets: Metadata[]
  captures: Receipt[]
  draft?: { id: string; text: string; target: string; imageId?: string }
}
function path(meta: Metadata) {
  check(uuid(meta.id) && typeof meta.mime === 'string' && Object.hasOwn(types, meta.mime))
  return `assets/${meta.id}.${types[meta.mime]}`
}
export async function packArchive(data: Snapshot) {
  const { graph, draft, rootCanvasId, captures, lastCanvasId } = data
  const assets = draft?.image ? [...data.assets, draft.image] : data.assets
  check(assets.length <= 10000)
  validateGraph(graph, rootCanvasId, new Set(data.assets.map((a) => a.id)))
  const contents: Contents = {
    graph,
    lastCanvasId,
    captures,
    assets: assets.map(({ original, sizes: _sizes, ...meta }) => {
      check(original.size === meta.bytes)
      return meta
    }),
    draft: draft && {
      id: draft.id,
      text: draft.text,
      target: draft.target,
      imageId: draft.image?.id,
    },
  }
  const files: Record<string, Uint8Array> = { 'workspace.json': encode(contents) }
  limit(files['workspace.json'].length, jsonLimit)
  limit(assets.reduce((sum, a) => sum + a.bytes, files['workspace.json'].length))
  for (const a of assets) files[path(a)] = new Uint8Array(await a.original.arrayBuffer())
  files['manifest.json'] = encode({
    schemaVersion: 1,
    date: new Date().toISOString(),
    rootCanvasId,
    files: Object.keys(files),
  })
  const bytes = zipSync(files, options)
  limit(bytes.length)
  return new Blob([bytes], { type: 'application/zip' })
}
export async function unpackArchive(file: Blob): Promise<Snapshot> {
  limit(file.size)
  const bytes = new Uint8Array(await file.arrayBuffer()),
    names = new Set<string>()
  let total = 0
  const files = unzipSync(bytes, {
    filter({ name, size, originalSize, compression }) {
      check(
        !names.has(name) &&
          names.size < 10002 &&
          compression === 0 &&
          size === originalSize &&
          size > 0,
      )
      check(
        name === 'workspace.json' ||
          name === 'manifest.json' ||
          /^assets\/[a-f\d-]{36}\.(png|jpg|webp|gif|avif)$/i.test(name),
      )
      if (name.endsWith('.json')) limit(size, jsonLimit)
      names.add(name)
      total += size
      limit(total)
      return true
    },
  })
  check(names.has('manifest.json') && names.has('workspace.json'))
  // v1 is a canonical stored ZIP. fflate does not check CRCs or local/central header agreement.
  const canonical = zipSync(files, options)
  check(canonical.length === bytes.length && bytes.every((b, i) => canonical[i] === b))
  const manifest = decode(files['manifest.json'])
  if (manifest.schemaVersion !== 1)
    throw Error('Unsupported backup version. Choose a version 1 ZIP.')
  const { rootCanvasId, date } = manifest
  check(uuid(rootCanvasId) && typeof date === 'string' && Number.isFinite(Date.parse(date)))
  check(
    JSON.stringify(manifest.files) ===
      JSON.stringify([...names].filter((n) => n !== 'manifest.json')),
  )
  const {
    graph,
    lastCanvasId,
    draft,
    assets: metadata,
    captures,
  }: Contents = decode(files['workspace.json'])
  check(Array.isArray(metadata) && metadata.length + 2 === names.size && Array.isArray(captures))
  const ids = new Set<string>()
  for (const m of metadata) {
    const data = files[path(m)]
    check(
      data &&
        data.length === m.bytes &&
        uuid(m.workspaceId) &&
        Number.isSafeInteger(m.rev) &&
        m.rev >= 0 &&
        typeof m.createdAt === 'string' &&
        Number.isFinite(Date.parse(m.createdAt)) &&
        typeof m.updatedAt === 'string' &&
        Number.isFinite(Date.parse(m.updatedAt)) &&
        !ids.has(m.id) &&
        typeof m.alt === 'string' &&
        m.width > 0 &&
        m.height > 0 &&
        m.width * m.height <= 60000000,
    )
    ids.add(m.id)
  }
  validateGraph(graph, rootCanvasId, ids)
  check(uuid(lastCanvasId) && Object.hasOwn(graph.canvases, lastCanvasId))
  const receipts = new Set<string>()
  for (const row of captures) {
    check(
      uuid(row.captureId) &&
        uuid(row.itemId) &&
        typeof row.createdAt === 'string' &&
        Number.isFinite(Date.parse(row.createdAt)) &&
        !receipts.has(row.captureId),
    )
    receipts.add(row.captureId)
  }
  if (draft !== undefined)
    check(
      uuid(draft.id) &&
        !receipts.has(draft.id) &&
        typeof draft.text === 'string' &&
        (draft.target === '' || uuid(draft.target)) &&
        (draft.imageId === undefined || ids.has(draft.imageId)),
    )
  for (const table of [graph.inbox, graph.nodes])
    for (const item of Object.values(table)) for (const id of assetIds(item.payload)) ids.delete(id)
  if (draft?.imageId) check(ids.delete(draft.imageId))
  check(ids.size === 0)
  const assets: Asset[] = []
  let image: Asset | undefined
  for (const m of metadata) {
    const original = new Blob([files[path(m)]], { type: m.mime })
    const decoded = await derive(original)
    check(decoded.width === m.width && decoded.height === m.height)
    const asset = { ...m, ...decoded, original }
    if (m.id === draft?.imageId) image = asset
    else assets.push(asset)
  }
  return {
    graph,
    rootCanvasId,
    lastCanvasId,
    assets,
    captures,
    draft: draft && { id: draft.id, text: draft.text, target: draft.target, image },
  }
}
