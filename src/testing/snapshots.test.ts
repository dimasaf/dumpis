import 'fake-indexeddb/auto'
import { afterEach, expect, it, vi } from 'vitest'
import { add, remove, replace } from '../domain/commands'
import { base, note, uid, type Asset, type Card, type Inbox } from '../domain/model'
import { activateBackup } from '../storage/backup'
import { Repository } from '../storage/repository'
import { listSnapshots, readSnapshot } from '../storage/snapshots'

function day(date: number, hour = 12) {
  vi.setSystemTime(new Date(2026, 0, date, hour))
}

async function setup() {
  vi.useFakeTimers({ toFake: ['Date'] })
  day(1, 23)
  const db = new Repository(uid())
  const { canvas, draft } = await db.load()
  const id = canvas.workspaceId
  const card: Card = {
    ...base(id),
    table: 'nodes',
    canvasId: canvas.id,
    x: 0,
    y: 0,
    width: 240,
    payload: note(),
  }
  return { db, id, card, draft }
}

afterEach(() => {
  vi.useRealTimers()
})

it('skips blank creation, deduplicates across tabs and rotates by local day per workspace', async () => {
  const { db, id, card } = await setup()
  const peer = new Repository(db.name)
  try {
    await db.commit([add(card)])
    expect(await listSnapshots(db, id)).toEqual([])
    const typed = { ...card, payload: note('First edit') }
    await db.commit([replace(card, typed)])
    await peer.load()
    await peer.commit([remove(typed)])
    const [first] = await listSnapshots(db, id)
    const saved = await readSnapshot(db, id, first.id)
    expect(saved.graph.nodes[card.id].payload).toEqual(typed.payload)
    day(2, 0)
    await peer.commit([add(typed)])
    expect(await listSnapshots(db, id)).toHaveLength(2)
    for (let date = 3; date <= 8; date++) {
      day(date)
      await peer.commit([replace(typed, { ...typed, payload: note(String(date)) })])
    }
    const entries = await listSnapshots(db, id)
    expect(entries.map((entry) => new Date(entry.createdAt).getDate())).toEqual([
      8, 7, 6, 5, 4, 3, 2,
    ])
    await expect(readSnapshot(db, id, first.id)).rejects.toThrow('no longer available')
    await activateBackup(db, id, saved)
    const restored = await db.load()
    expect(restored.graph.nodes[card.id].payload).toEqual(typed.payload)
    await db.commit([remove(restored.graph.nodes[card.id])])
    expect(await listSnapshots(db, restored.canvas.workspaceId)).toHaveLength(1)
    await activateBackup(db, restored.canvas.workspaceId)
    expect((await db.load()).graph.nodes[card.id].payload).toEqual(note('8'))
    expect(await listSnapshots(db, id)).toEqual(entries)
  } finally {
    peer.close()
    await db.delete()
  }
})

it('keeps originals and draft photos through capture and collection until snapshots expire', async () => {
  const { db, id, card, draft } = await setup()
  try {
    const image: Asset = {
      ...base(id),
      original: new Blob(['original']),
      sizes: {},
      bytes: 8,
      mime: 'image/png',
      width: 10,
      height: 10,
      alt: '',
    }
    const pending = { ...draft, text: 'Not sent', image: { ...image, id: uid() } }
    await db.saveDraft(id, pending)
    db.stage(image)
    const photo: Card = {
      ...card,
      payload: { kind: 'image', assetId: image.id, ratio: 1, caption: '' },
    }
    await db.commit([add(photo)])
    await db.commit([remove(photo)])
    day(2)
    const item: Inbox = {
      ...base(id),
      table: 'inbox',
      payload: { kind: 'image', assetId: pending.image.id, ratio: 1, caption: pending.text },
    }
    await db.capture(pending, item)
    await db.commit([remove(item)])
    const orphan = uid()
    await db.table('assets').add({ ...image, id: orphan, managed: true })
    await db.collectOrphans()
    expect(await db.readAsset(id, orphan)).toBeUndefined()
    const [second, first] = await listSnapshots(db, id)
    const saved = await readSnapshot(db, id, first.id)
    expect(saved.assets.map((asset) => asset.id)).toEqual([image.id])
    expect(await saved.assets[0].original.text()).toBe('original')
    expect(saved.draft?.image?.id).toBe(pending.image.id)
    expect(await saved.draft?.image?.original.text()).toBe('original')
    const captured = await readSnapshot(db, id, second.id)
    expect(captured.draft).toBeUndefined()
    expect(captured.captures).toMatchObject([{ itemId: item.id, captureId: pending.id }])
    expect(captured.graph.inbox[item.id].payload).toEqual(item.payload)
    await activateBackup(db, id, saved)
    const restored = await db.load()
    expect(restored.draft.text).toBe(pending.text)
    expect(await restored.draft.image?.original.text()).toBe('original')
    await activateBackup(db, restored.canvas.workspaceId)
    await db.load()
    for (let date = 3; date <= 9; date++) {
      day(date)
      await db.commit([add({ ...card, id: uid(), payload: note('Changed') })])
    }
    await db.collectOrphans()
    expect(await db.table('assets').where('workspaceId').equals(id).count()).toBe(0)
  } finally {
    await db.delete()
  }
})

it('isolates snapshot failure from committed changes and retries without losing earlier copies', async () => {
  const { db, id, card } = await setup()
  try {
    for (let date = 1; date <= 7; date++) {
      day(date)
      await db.commit([add({ ...card, id: uid(), payload: note(String(date)) })])
    }
    const entries = await listSnapshots(db, id)
    day(8)
    const fail = () => {
      throw new DOMException('Full', 'QuotaExceededError')
    }
    db.table('snapshots').hook('creating', fail)
    const edited = { ...card, payload: note('Keep this') }
    await db.commit([add(edited)])
    expect(db.snapshotFailed).toBe(true)
    expect((await db.load()).graph.nodes[card.id].payload).toEqual(edited.payload)
    expect(await listSnapshots(db, id)).toEqual(entries)
    db.table('snapshots').hook.creating.unsubscribe(fail)
    await db.commit([remove(edited)])
    expect(db.snapshotFailed).toBe(false)
    expect((await listSnapshots(db, id))[0].createdAt).toBe(new Date().toISOString())
  } finally {
    await db.delete()
  }
})
