import Dexie from 'dexie'
import {
  base,
  emptyGraph,
  title,
  uid,
  type Asset,
  type Canvas,
  type Item,
  type Inbox,
  type Card,
  type CanvasView,
  type Graph,
} from '../domain/model'
import { origin } from '../geometry'
import type { Command } from '../domain/commands'
import { assetIds } from '../domain/images'
import { decodeAsset, decodeDraft, encodeAsset, encodeAssets } from './binaries'
import { saveDailySnapshot } from './snapshots'

const key = '[workspaceId+id],workspaceId'
const tables = ['canvases', 'nodes', 'edges', 'groups', 'inbox'] as const
export type Preferences = {
  profile: 'local'
  activeWorkspaceId: string
  lastCanvasId: string
  sidebar: boolean
  minimap?: boolean
  draft?: string
  previousWorkspaceId?: string
}
export type Draft = { id: string; text: string; target: string; image?: Asset }
export const blankDraft = (): Draft => ({ id: uid(), text: '', target: '' })
export class MissingGroup extends Error {}
export class DraftConflict extends Error {}
export class Conflict extends Error {
  constructor(public item: Item) {
    super('Another tab changed this item.')
  }
}
export class Repository extends Dexie {
  private staged = new Map<string, Asset>()
  private draftId?: string
  private lastSnapshot?: string
  snapshotFailed = false
  revisions = new Map<string, number>()
  changed?: () => void
  constructor(
    name = 'loosely',
    readonly privateCache = false,
  ) {
    super(name)
    this.version(1).stores({
      workspaces: 'id,updatedAt',
      canvases: key + ',parentPortalId',
      settings: 'profile',
      nodes: key + ',canvasId,groupId',
      edges: key + ',canvasId,sourceId,targetId',
      groups: key + ',[canvasId+order]',
      inbox: key + ',createdAt',
      assets: key,
      captures: '[workspaceId+captureId],workspaceId',
      snapshots: key + ',[workspaceId+createdAt]',
    })
    this.version(2)
      .stores({ nodes: key + ',canvasId,groupId,[workspaceId+canvasId]' })
      .upgrade((tx) =>
        tx
          .table('nodes')
          .toCollection()
          .modify((row) => {
            row.rev ??= 1
          }),
      )
    if (privateCache) this.version(3).stores({ pending: 'id', sync: 'id' })
  }
  async markChanged(id: string) {
    if (!this.privateCache) return
    await this.table('pending').put({ id, operationId: uid() })
    if (this.changed) Dexie.currentTransaction!.on('complete', this.changed)
  }
  async load() {
    return this.transaction('rw', this.tables, async () => {
      let prefs: Preferences = await this.table('settings').get('local')
      if (!prefs) {
        if (this.privateCache && (await this.table('workspaces').count()))
          throw Error('Choose an account workspace before opening it.')
        const w = uid(),
          id = uid()
        const root: Canvas = {
          ...base(w, id),
          table: 'canvases',
          name: 'All thoughts',
          parentPortalId: null,
          viewport: origin,
        }
        prefs = {
          profile: 'local',
          activeWorkspaceId: w,
          lastCanvasId: id,
          sidebar: true,
        }
        await this.table('workspaces').add({ ...base(w, w), rootCanvasId: id, schemaVersion: 1 })
        await this.table('canvases').add(root)
        await this.table('settings').add(prefs)
        await this.markChanged(w)
      }
      const w = prefs.activeWorkspaceId
      const workspace = await this.table('workspaces').get(w)
      let draft = decodeDraft(workspace.draft)
      if (!draft && prefs.draft) {
        draft = { ...blankDraft(), text: prefs.draft }
        await this.table('workspaces').update(w, { draft })
        await this.table('settings').update('local', { draft: undefined })
      }
      this.draftId = draft?.id
      const graph: Graph = emptyGraph()
      this.revisions.clear()
      for (const table of tables) {
        const rows: Item[] = await this.table(table).where('workspaceId').equals(w).toArray()
        for (const row of rows) {
          // Root records created before subcanvases lacked the command discriminator.
          if (table === 'canvases') row.table = 'canvases'
          this.revisions.set(row.id, row.rev)
          Object.assign(graph[table], { [row.id]: row })
        }
      }
      const canvas =
        graph.canvases[prefs.lastCanvasId] ??
        Object.values(graph.canvases).find((c) => !c.parentPortalId)!
      return { graph, prefs, canvas, draft: draft ?? blankDraft() }
    })
  }
  async active(id: string): Promise<Preferences> {
    const prefs: Preferences = await this.table('settings').get('local')
    if (prefs.activeWorkspaceId !== id) throw Error('The workspace changed. Reload before saving.')
    return prefs
  }
  async saveDraft(workspaceId: string, draft: Draft) {
    const stored = draft.image ? { ...draft, image: await encodeAsset(this, draft.image) } : draft
    await this.transaction('rw', ['workspaces', 'settings'], async () => {
      await this.active(workspaceId)
      const row = await this.table('workspaces').get(workspaceId)
      if (row.draft?.id !== this.draftId) throw new DraftConflict()
      await this.table('workspaces').put({ ...row, draft: stored })
    })
    this.draftId = draft.id
  }
  async capture(draft: Draft, item: Card | Inbox) {
    const { workspaceId, id } = item
    const saved = await this.transaction(
      'rw',
      [
        'captures',
        'workspaces',
        'settings',
        'assets',
        'groups',
        'canvases',
        item.table,
        ...(this.privateCache ? ['pending'] : []),
      ],
      async () => {
        await this.active(workspaceId)
        const ledger = this.table('captures')
        if (await ledger.get([workspaceId, draft.id])) return false
        const workspace = await this.table('workspaces').get(workspaceId)
        if (workspace.draft?.id !== draft.id) throw new DraftConflict()
        if (item.table === 'nodes') {
          const group = await this.table('groups').get([workspaceId, draft.target])
          if (!group || group.canvasId !== item.canvasId || item.groupId !== group.id)
            throw new MissingGroup()
        }
        if (workspace.draft.image)
          await this.table('assets').add({ ...workspace.draft.image, managed: true })
        await this.table(item.table).add({ ...item, rev: 1 })
        await ledger.add({
          workspaceId,
          captureId: draft.id,
          itemId: id,
          createdAt: item.createdAt,
        })
        await this.table('workspaces').update(workspaceId, { draft: undefined })
        await this.markChanged(workspaceId)
        return true
      },
    )
    this.draftId = undefined
    if (saved) {
      this.revisions.set(id, 1)
      await this.snapshotAfterSave(workspaceId)
    }
    return saved
  }
  private async snapshotAfterSave(workspaceId: string) {
    const now = new Date()
    const day = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
    const key = `${workspaceId}:${day}`
    if (this.lastSnapshot === key) {
      this.snapshotFailed = false
      return
    }
    try {
      await saveDailySnapshot(this, workspaceId, day, now.toISOString())
      this.lastSnapshot = key
      this.snapshotFailed = false
    } catch {
      // The edit is already durable. Retry the snapshot on the next change, not the edit.
      this.snapshotFailed = true
    }
  }
  async commit(cmd: Command) {
    const changes = new Map<string, number>()
    const attachments = new Set<Asset>()
    if (this.staged.size)
      for (const { after } of cmd) {
        if (after?.table !== 'nodes' && after?.table !== 'inbox') continue
        for (const id of assetIds(after.payload)) {
          const asset = this.staged.get(id)
          if (asset && asset.workspaceId === after.workspaceId) attachments.add(asset)
        }
      }
    const files = attachments.size ? await encodeAssets(this, attachments) : attachments
    await this.transaction(
      'rw',
      [
        ...tables,
        'settings',
        ...(attachments.size ? ['assets'] : []),
        ...(this.privateCache ? ['pending'] : []),
      ],
      async () => {
        if (cmd.length) {
          const id = (cmd[0].after ?? cmd[0].before)!.workspaceId
          await this.active(id)
          await this.markChanged(id)
        }
        for (const asset of files) await this.table('assets').add({ ...asset, managed: true })
        for (const { before, after } of cmd) {
          const row = (after ?? before)!
          const { id, workspaceId, table } = row
          const key = [workspaceId, id]
          const db = this.table(table)
          const current: Item | undefined = await db.get(key)
          const expected = changes.get(id) ?? this.revisions.get(id) ?? 0
          if ((current?.rev ?? 0) !== expected || !!current !== !!before) throw new Conflict(row)
          if (after) {
            const rev = expected + 1
            await db.put({ ...after, rev, updatedAt: new Date().toISOString() })
            changes.set(id, rev)
          } else {
            await db.delete(key)
            changes.set(id, 0)
          }
        }
        // A stale tab must not strand a newly added card in a deleted subcanvas.
        const checked = new Set<string>()
        for (const { before, after } of cmd) {
          if (after && 'canvasId' in after && !before && !checked.has(after.canvasId)) {
            if (!(await this.table('canvases').get([after.workspaceId, after.canvasId])))
              throw new Conflict(after)
            checked.add(after.canvasId)
          }
          if (before?.table === 'canvases' && !after)
            for (const table of ['nodes', 'edges', 'groups'])
              if (
                await this.table(table)
                  .where('canvasId')
                  .equals(before.id)
                  .and((row) => row.workspaceId === before.workspaceId)
                  .first()
              )
                throw new Conflict(before)
          if (
            after?.table === 'nodes' &&
            after.groupId &&
            (before?.table !== 'nodes' ||
              before.groupId !== after.groupId ||
              before.canvasId !== after.canvasId)
          ) {
            const group = await this.table('groups').get([after.workspaceId, after.groupId])
            if (group?.canvasId !== after.canvasId) throw new Conflict(after)
          }
          if (
            before?.table === 'groups' &&
            !after &&
            (await this.table('nodes')
              .where('groupId')
              .equals(before.id)
              .and((row) => row.workspaceId === before.workspaceId)
              .first())
          )
            throw new Conflict(before)
        }
      },
    )
    changes.forEach((rev, id) => this.revisions.set(id, rev))
    for (const asset of attachments) this.staged.delete(asset.id)
    // Creating a note opens its editor; wait for content before taking today's copy.
    const first = cmd[0]
    if (!first) return
    if (!first.before && first.after?.table === 'nodes') {
      const { payload } = first.after
      if (
        (payload.kind === 'note' || payload.kind === 'text') &&
        !title(payload).trim() &&
        !assetIds(payload).length &&
        cmd.every((change) => change === first || change.after?.table === 'edges')
      )
        return
    }
    await this.snapshotAfterSave((first.after ?? first.before)!.workspaceId)
  }
  async remember(c: Canvas, view: CanvasView, entered: boolean) {
    await this.transaction('rw', ['canvases', 'settings'], async () => {
      await this.active(c.workspaceId)
      const found = await this.table('canvases').update([c.workspaceId, c.id], {
        ...view,
        updatedAt: new Date().toISOString(),
      })
      if (found && entered) await this.table('settings').update('local', { lastCanvasId: c.id })
    })
  }
  async preferences(update: Partial<Pick<Preferences, 'sidebar' | 'minimap'>>) {
    await this.table('settings').update('local', update)
  }
  stage(asset: Asset) {
    this.staged.set(asset.id, asset)
  }
  discard(id: string) {
    this.staged.delete(id)
  }
  async readAsset(workspaceId: string, id: string): Promise<Asset | undefined> {
    const pending = this.staged.get(id)
    if (pending?.workspaceId === workspaceId) return pending
    const row = await this.table('assets').get([workspaceId, id])
    return row && decodeAsset(row)
  }
  async collectOrphans() {
    await this.transaction(
      'rw',
      ['nodes', 'inbox', 'assets', 'settings', 'snapshots', ...(this.privateCache ? ['sync'] : [])],
      async () => {
        const prefs: Preferences | undefined = await this.table('settings').get('local')
        if (!prefs) return
        const workspaceId = prefs.activeWorkspaceId
        const assets = this.table<Asset, [string, string]>('assets')
        const keys = await assets.where('workspaceId').equals(workspaceId).primaryKeys()
        if (!keys.length) return
        const unused = new Set(keys.map(([, id]) => id))
        if (this.privateCache) {
          const sync = await this.table('sync').get(workspaceId)
          for (const asset of sync?.flight?.snapshot.assets ?? []) unused.delete(asset.id)
        } else {
          await this.table('settings')
            .where('profile')
            .startsWith('transfer:')
            .each((ticket) => {
              for (const asset of ticket.flight.snapshot.assets) unused.delete(asset.id)
            })
        }
        for (const table of ['nodes', 'inbox'])
          await this.table(table)
            .where('workspaceId')
            .equals(workspaceId)
            .each(({ payload }) => {
              for (const id of assetIds(payload)) unused.delete(id)
            })
        if (unused.size)
          await this.table('snapshots')
            .where('workspaceId')
            .equals(workspaceId)
            .each(({ ids }) => {
              // Unknown formats may reference any original.
              if (!Array.isArray(ids)) unused.clear()
              else for (const id of ids) unused.delete(id)
            })
        // Legacy tabs never took the history lock. Their unreferenced files may still be undoable.
        for (const id of unused) {
          const key: [string, string] = [workspaceId, id]
          if ((await this.table('assets').get(key))?.managed) await assets.delete(key)
        }
      },
    )
  }
}
export let repository = new Repository()
export function useRepository(db: Repository) {
  repository = db
}
