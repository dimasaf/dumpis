import 'fake-indexeddb/auto'
import { expect, it } from 'vitest'
import { add, replace } from '../domain/commands'
import { base, note, uid, type Card } from '../domain/model'
import { blankDraft, Repository } from '../storage/repository'
import { snapshot } from '../storage/backup'
import {
  acknowledge,
  applyRemote,
  preparePush,
  published,
  saveImport,
  selectWorkspace,
} from '../account/cache'
import { validateSnapshot } from '../../shared/validate'

it('replays the submitted operation after reopen without acknowledging a later offline edit', async () => {
  const db = new Repository(uid(), true)
  try {
    const { canvas } = await db.load()
    const id = canvas.workspaceId
    const card: Card = {
      ...base(id),
      table: 'nodes',
      canvasId: canvas.id,
      x: 2,
      y: 3,
      width: 240,
      payload: note('first'),
    }
    await db.commit([add(card)])
    const first = (await preparePush(db, id))!.flight
    await db.commit([replace(card, { ...card, payload: note('later') })])
    db.close()
    await db.open()
    expect((await preparePush(db, id))!.flight).toEqual(first)
    await acknowledge(db, id, first, 1)
    const second = (await preparePush(db, id))!.flight
    expect(second.operationId).not.toBe(first.operationId)
    expect(second.baseRevision).toBe(1)
    expect(second.snapshot.graph.nodes[card.id].payload).toEqual(note('later'))
    await acknowledge(db, id, second, 2)
    expect(await preparePush(db, id)).toBeUndefined()
    await expect(db.commit([add(card)])).rejects.toThrow()
    expect(await preparePush(db, id)).toBeUndefined()
  } finally {
    await db.delete()
  }
})

it('keeps draft and camera local, rekeys receipts, and includes edits after an interrupted guest transfer', async () => {
  const guest = new Repository(uid()),
    account = new Repository(uid(), true)
  try {
    const { canvas } = await guest.load()
    const id = canvas.workspaceId,
      target = uid()
    const first = { ...blankDraft(), text: 'capture' }
    await guest.saveDraft(id, first)
    await guest.capture(first, { ...base(id), table: 'inbox', payload: note('capture') })
    const draft = { ...blankDraft(), text: 'unsent' }
    await guest.saveDraft(id, draft)
    const data = await snapshot(guest, id)
    const sent = { operationId: uid(), baseRevision: 0, snapshot: published(data, target) }
    validateSnapshot(sent.snapshot, target)
    expect(sent.snapshot.graph.canvases[canvas.id]).not.toHaveProperty('viewport')
    expect(JSON.stringify(sent)).not.toContain('unsent')
    expect(sent.snapshot.captures[0]).not.toHaveProperty('workspaceId')
    await guest.commit([add({ ...base(id), table: 'inbox', payload: note('later') })])
    await saveImport(account, target, await snapshot(guest, id), sent, 1)
    await selectWorkspace(account, target)
    expect((await account.load()).draft.text).toBe('unsent')
    const { flight } = (await preparePush(account, target))!
    expect(Object.values(flight.snapshot.graph.inbox).map((i) => i.payload)).toContainEqual(
      note('later'),
    )
    await acknowledge(account, target, flight, 2)
    const remote = structuredClone(flight.snapshot)
    remote.graph.inbox = {}
    await applyRemote(
      account,
      { id: target, revision: 3, updatedAt: canvas.updatedAt, name: canvas.name, snapshot: remote },
      [],
    )
    const loaded = await account.load()
    expect(loaded.draft.text).toBe('unsent')
    expect(loaded.graph.inbox).toEqual({})
    expect(Object.keys((await guest.load()).graph.inbox)).toHaveLength(2)
  } finally {
    await guest.delete()
    await account.delete()
  }
})
