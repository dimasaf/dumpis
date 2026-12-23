import type { Asset } from '../domain/model'
import type { Draft, Repository } from './repository'

// Some private WebKit stores reject Blob writes even though IndexedDB itself works.
async function supportsBlobs(db: Repository) {
  try {
    await db.transaction('rw', 'assets', async () => {
      const assets = db.table('assets')
      const key = await assets.add({ workspaceId: '', id: '', original: new Blob(['probe']) })
      await assets.delete(key)
    })
    return true
  } catch (error) {
    if (
      error instanceof Error &&
      (error.name === 'UnknownError' || error.name === 'DataCloneError')
    )
      return false
    blobs = undefined
    throw error
  }
}
let blobs: Promise<boolean> | undefined
const bytes = new WeakMap<Blob, Promise<ArrayBuffer>>()
function buffer(blob: Blob) {
  let result = bytes.get(blob)
  if (!result) {
    result = blob.arrayBuffer()
    bytes.set(blob, result)
  }
  return result
}
export async function encodeAsset(db: Repository, asset: Asset) {
  if (await (blobs ??= supportsBlobs(db))) return asset
  const sizes: Record<string, { data: ArrayBuffer; type: string }> = {}
  for (const [width, photo] of Object.entries(asset.sizes))
    sizes[width] = { data: await buffer(photo), type: photo.type }
  return { ...asset, original: await buffer(asset.original), sizes }
}
type Stored = Awaited<ReturnType<typeof encodeAsset>>
export async function encodeAssets(db: Repository, assets: Iterable<Asset>) {
  const files: Stored[] = []
  for (const asset of assets) files.push(await encodeAsset(db, asset))
  return files
}
export function decodeAsset(row: Stored): Asset {
  if (row.original instanceof Blob) return row as Asset
  const sizes: Record<number, Blob> = {}
  for (const [width, value] of Object.entries(row.sizes))
    if ('data' in value) sizes[Number(width)] = new Blob([value.data], { type: value.type })
  return { ...row, original: new Blob([row.original], { type: row.mime }), sizes }
}
export function decodeDraft(draft?: Draft) {
  return draft?.image ? { ...draft, image: decodeAsset(draft.image) } : draft
}
