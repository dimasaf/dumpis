import 'fake-indexeddb/auto'
import { it, expect } from 'vitest'
import { zipSync, unzipSync } from 'fflate'
import { add, remove } from '../domain/commands'
import { base, note, uid, type Card, type Group, type Inbox } from '../domain/model'
import { Spatial } from '../geometry'
import { vacant } from '../geometry/placement'
import { MissingGroup, Repository, blankDraft, DraftConflict } from '../storage/repository'
import { snapshot, activateBackup } from '../storage/backup'
import { packArchive, unpackArchive } from '../storage/archive'

it('retains a legacy draft, rejects stale targets and commits only one receipt across retries and tabs', async () => {
  const db = new Repository(uid()),
    peer = new Repository(db.name)
  try {
    const { canvas } = await db.load(),
      w = canvas.workspaceId
    await db.table('settings').update('local', { draft: 'Test a warmer glow' })
    const legacy = await db.load()
    expect(legacy.draft.text).toBe('Test a warmer glow')
    const group: Group = {
      ...base(w),
      table: 'groups',
      canvasId: canvas.id,
      name: 'Player',
      mainNodeId: null,
      palette: 1,
      order: 0,
    }
    await db.commit([add(group)])
    const first = { ...legacy.draft, target: group.id, id: uid() }
    await db.saveDraft(w, first)
    await peer.load()
    await peer.commit([remove(group)])
    const card: Card = {
      ...base(w),
      table: 'nodes',
      groupId: group.id,
      canvasId: canvas.id,
      x: 0,
      y: 0,
      width: 240,
      payload: note(first.text),
    }
    await expect(db.capture(first, card)).rejects.toBeInstanceOf(MissingGroup)
    expect((await db.load()).draft).toEqual(first)
    expect(await db.table('captures').count()).toBe(0)
    const draft = { ...first, target: '', id: uid() }
    await db.saveDraft(w, draft)
    await expect(peer.saveDraft(w, first)).rejects.toBeInstanceOf(DraftConflict)
    await peer.load()
    const item: Inbox = { ...base(w), table: 'inbox', payload: card.payload }
    const results = await Promise.all([
      db.capture(draft, item),
      peer.capture(draft, { ...item, id: uid() }),
    ])
    expect(results.sort()).toEqual([false, true])
    expect(await db.table('captures').count()).toBe(1)
    const loaded = await db.load()
    expect(loaded.draft.text).toBe('')
    const stored = Object.values(loaded.graph.inbox)
    expect(stored).toHaveLength(1)
    const placed = { ...card, groupId: undefined }
    await db.commit([add(placed), remove(stored[0])])
    await expect(peer.commit([add({ ...placed, id: uid() }), remove(stored[0])])).rejects.toThrow()
    expect(await db.table('nodes').count()).toBe(1)
    expect(await db.table('inbox').count()).toBe(0)
  } finally {
    peer.close()
    await db.delete()
  }
})

it('leaves a 24px gutter on the right and turns around occupied positions', () => {
  const index = new Spatial()
  const card: Card = {
    ...base(uid()),
    table: 'nodes',
    canvasId: uid(),
    x: 0,
    y: 0,
    width: 240,
    payload: note('Test'),
  }
  index.update(card)
  expect(vacant(card, index, [card])).toEqual({ x: 264, y: 0 })
  for (const x of [264, 528]) index.update({ ...card, id: uid(), x })
  expect(vacant(card, index, [card])).toEqual({ x: 528, y: 110 })
})

it('checks ZIP paths, sizes, CRC and versions, preserves rollback data and rejects stale tab writes', async () => {
  const db = new Repository(uid())
  try {
    const { canvas } = await db.load(),
      w = canvas.workspaceId
    const card: Card = {
      ...base(w),
      table: 'nodes',
      canvasId: canvas.id,
      x: 12,
      y: -38,
      width: 240,
      payload: note('Backup'),
    }
    await db.commit([add(card)])
    const draft = { ...blankDraft(), text: 'Unsent' }
    await db.saveDraft(w, draft)
    const saved = await snapshot(db, w),
      zip = await packArchive(saved)
    const bytes = new Uint8Array(await zip.arrayBuffer()),
      files = unzipSync(bytes)
    const corrupt = bytes.slice()
    corrupt[50] ^= 1
    await expect(unpackArchive(new Blob([corrupt]))).rejects.toThrow()
    const opts = { level: 0 as const, mtime: new Date(2000, 0, 1) }
    await expect(
      unpackArchive(new Blob([zipSync({ ...files, '../bad': bytes }, opts)])),
    ).rejects.toThrow()
    await expect(unpackArchive(new Blob([zipSync(files, { level: 6 })]))).rejects.toThrow()
    const manifest = JSON.parse(new TextDecoder().decode(files['manifest.json']))
    files['manifest.json'] = new TextEncoder().encode(
      JSON.stringify({ ...manifest, schemaVersion: 999 }),
    )
    await expect(unpackArchive(new Blob([zipSync(files, opts)]))).rejects.toThrow('version')
    expect(await snapshot(db, w)).toEqual(saved)
    const staged = await unpackArchive(zip)
    expect(staged.graph).toEqual(saved.graph)
    expect(staged.draft).toEqual(draft)
    await db.commit([remove(card)])
    const receipt = { captureId: uid(), itemId: card.id, createdAt: card.createdAt }
    await expect(
      activateBackup(db, w, { ...staged, captures: [receipt, receipt] }),
    ).rejects.toThrow()
    expect(await db.table('workspaces').count()).toBe(1)
    expect((await db.load()).graph.nodes).toEqual({})
    await activateBackup(db, w, staged)
    await expect(db.commit([add(card)])).rejects.toThrow('workspace changed')
    const restored = await db.load()
    expect(restored.graph.nodes[card.id]).toMatchObject({
      ...saved.graph.nodes[card.id],
      workspaceId: restored.canvas.workspaceId,
    })
    await activateBackup(db, restored.canvas.workspaceId)
    const previous = await db.load()
    expect(previous.canvas.workspaceId).toBe(w)
    expect(previous.graph.nodes).toEqual({})
    expect(previous.draft).toEqual(draft)
  } finally {
    await db.delete()
  }
})
