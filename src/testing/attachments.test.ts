import 'fake-indexeddb/auto'
import { expect, it } from 'vitest'
import { add, apply, invert, remove } from '../domain/commands'
import { assetIds, embed, changePicture, pictures } from '../domain/images'
import { base, emptyGraph, note, type Card } from '../domain/model'
import { Conflict, Repository } from '../storage/repository'

const photo: Card = {
  ...base('w', 'a'),
  table: 'nodes',
  canvasId: 'c',
  x: 40,
  y: 70,
  width: 240,
  groupId: 'g',
  payload: { kind: 'image', assetId: 'file', caption: 'Radio', ratio: 2 },
}
const target: Card = { ...photo, id: 'b', payload: note('Text') }

it('merges connections and group role without a self-loop and restores them in one inverse', () => {
  const graph = emptyGraph()
  graph.nodes = { a: photo, b: target, c: { ...target, id: 'c' } }
  graph.groups.g = {
    ...base('w', 'g'),
    table: 'groups',
    canvasId: 'c',
    palette: 1,
    mainNodeId: 'a',
    name: 'Ideas',
    order: 0,
  }
  graph.edges.direct = {
    ...base('w', 'direct'),
    table: 'edges',
    canvasId: 'c',
    sourceId: 'a',
    targetId: 'b',
    sourceSide: 'left',
    targetSide: 'right',
    direction: 'both',
  }
  graph.edges.other = {
    ...graph.edges.direct,
    id: 'other',
    sourceId: 'c',
    targetId: 'a',
    label: 'source',
  }
  const command = embed(graph, photo, target)
  const merged = apply(graph, command)
  expect(merged.nodes.a).toBeUndefined()
  expect(merged.groups.g.mainNodeId).toBe('b')
  expect(merged.edges.direct).toBeUndefined()
  expect(merged.edges.other).toMatchObject({ targetId: 'b', label: 'source', direction: 'both' })
  expect(assetIds(merged.nodes.b.payload)).toEqual(['file'])
  expect(apply(merged, invert(command))).toEqual(graph)
  const converted = apply(graph, embed(graph, photo))
  expect(converted.edges).toEqual(graph.edges)
  expect(assetIds(converted.nodes.a.payload)).toEqual(['file'])
})

it('extracts only one copy of a nested attachment and keeps undo exact', () => {
  const image = { type: 'image', attrs: { src: 'file' } }
  const doc = { type: 'doc', content: [{ type: 'blockquote', content: [image, { ...image }] }] }
  const card: Card = { ...target, payload: { kind: 'note', doc } }
  const graph = { ...emptyGraph(), nodes: { b: card } }
  const command = changePicture(card, pictures(doc)[1], {}, photo)
  const moved = apply(graph, command)
  expect(assetIds(moved.nodes.b.payload)).toEqual(['file'])
  expect(moved.nodes.a).toEqual(photo)
  expect(apply(moved, invert(command))).toEqual(graph)
})

it('rolls back binaries on conflict, retries and protects inbox and snapshot references during collection', async () => {
  const db = new Repository('asset-test')
  try {
    const { canvas } = await db.load()
    const { workspaceId } = canvas
    const card = { ...photo, workspaceId, canvasId: canvas.id, groupId: undefined }
    const original = new Blob(['original'])
    db.stage({
      ...base(workspaceId, 'file'),
      width: 100,
      height: 50,
      mime: 'image/png',
      bytes: original.size,
      original,
      sizes: {},
      alt: '',
    })
    await db.table('nodes').add({ ...card, rev: 1 })
    await expect(db.commit([add(card)])).rejects.toBeInstanceOf(Conflict)
    expect(await db.table('assets').count()).toBe(0)
    expect(await (await db.readAsset(workspaceId, 'file'))?.original.text()).toBe('original')
    await db.table('nodes').clear()
    await db.commit([add(card)])
    await db.collectOrphans()
    expect(await db.table('assets').count()).toBe(1)
    const inbox = { ...base(workspaceId, 'in'), table: 'inbox' as const, payload: card.payload }
    await db.commit([remove(card), add(inbox)])
    await db.collectOrphans()
    expect(await db.table('assets').count()).toBe(1)
    await db.commit([remove(inbox)])
    await db.table('snapshots').add(base(workspaceId))
    await db.collectOrphans()
    expect(await db.table('assets').count()).toBe(1)
    await db.table('snapshots').clear()
    await db.table('assets').add({ ...base(workspaceId, 'legacy'), original })
    await db.collectOrphans()
    expect(await db.table('assets').toCollection().primaryKeys()).toEqual([[workspaceId, 'legacy']])
  } finally {
    await db.delete()
  }
})
