import type { Repository } from './repository'
import { readAssets, readWorkspace, type Snapshot } from './backup'

type Entry = { id: string; createdAt: string }
type Stored = Entry & {
  workspaceId: string
  data: Omit<Snapshot, 'assets'>
  ids: string[]
  draftImageId?: string
}

export async function listSnapshots(db: Repository, id: string): Promise<Entry[]> {
  const entries: Entry[] = []
  // Both dates are indexed: listing recovery points need not load seven graphs.
  await db
    .table<Stored, [string, string]>('snapshots')
    .where('[workspaceId+createdAt]')
    .between([id, ''], [id, '\uffff'])
    .reverse()
    .eachKey((key, cursor) => {
      entries.push({ id: cursor.primaryKey[1], createdAt: (key as string[])[1] })
    })
  return entries
}

export function saveDailySnapshot(
  db: Repository,
  workspaceId: string,
  day: string,
  createdAt: string,
) {
  return db.transaction('rw', db.tables, async () => {
    const entries = await listSnapshots(db, workspaceId)
    if (entries.some(({ id }) => id === day)) return
    const { ids, ...data } = await readWorkspace(db, workspaceId)
    const image = data.draft?.image
    if (ids.length || image) {
      const assets = db.table('assets')
      const keys = await assets.where('workspaceId').equals(workspaceId).primaryKeys()
      const available = new Set(keys.map((key) => (key as [string, string])[1]))
      if (ids.some((id) => !available.has(id))) throw Error('A referenced image is missing.')
      if (image) {
        // Drafts live inline until capture. Share one stored copy without claiming its capture ID.
        const id = `draft:${image.id}`
        if (!available.has(id)) await assets.add({ ...image, id, managed: true })
        ids.push(id)
        delete data.draft!.image
      }
    }
    const snapshots = db.table<Stored>('snapshots')
    for (const entry of entries.slice(6)) await snapshots.delete([workspaceId, entry.id])
    await snapshots.add({ workspaceId, id: day, createdAt, data, ids, draftImageId: image?.id })
  })
}

export function readSnapshot(db: Repository, id: string, key: string): Promise<Snapshot> {
  return db.transaction('r', ['snapshots', 'assets'], async () => {
    const entry = await db.table<Stored>('snapshots').get([id, key])
    if (!entry?.data) throw Error('This snapshot is no longer available.')
    const { data, ids, draftImageId } = entry
    const assets = await readAssets(db, id, ids)
    if (draftImageId && data.draft) data.draft.image = { ...assets.pop()!, id: draftImageId }
    return { ...data, assets }
  })
}
