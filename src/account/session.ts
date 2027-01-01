import { create } from 'zustand'
import { uid } from '../domain/model'
import { get, set } from '../state/workspace'
import { queue } from '../storage/queue'
import { repository, useRepository, type Repository } from '../storage/repository'
import {
  accountDB,
  accountKey,
  device,
  guestKey,
  modeKey,
  profile,
  transfer,
  transferKey,
  type Owner,
} from '../storage/profile'
import { selectWorkspace } from './cache'
import { SessionExpired, Sync } from './sync'

type Mode = 'guest' | 'account' | 'local'
type Session = {
  mode: Mode
  owner?: Owner
  hasLocal: boolean
  enabled: boolean
  status:
    | 'Saving'
    | 'Saved on this device'
    | 'Offline · Changes pending'
    | 'Syncing'
    | 'Synced'
    | 'Sync failed'
  error?: string
  expired: boolean
  conflict: boolean
  pending: boolean
  transferring: boolean
  workspaces: { id: string; name: string }[]
  active?: string
}
export const useSession = create<Session>(() => ({
  mode: 'guest',
  hasLocal: false,
  enabled: false,
  status: 'Saved on this device',
  expired: false,
  conflict: false,
  pending: false,
  transferring: false,
  workspaces: [],
}))
const update = useSession.setState
const session = useSession.getState
let timer: number | undefined
let controller = new AbortController()
let running: Promise<void> | undefined
function stop() {
  clearTimeout(timer)
  controller.abort()
  controller = new AbortController()
}
function navigate(mode: Mode) {
  stop()
  sessionStorage.setItem(modeKey, mode)
  location.reload()
}
async function settled() {
  await queue.flush()
  if (get().savingCapture || queue.error || get().importing || queue.jobs.length)
    throw Error('Finish local saves or export your work before continuing.')
}
export async function openLocal() {
  await settled()
  navigate('local')
}
export async function openGuest() {
  await settled()
  navigate('guest')
}

export async function prepareSession() {
  const { current, db, mode, hasLocal } = await profile()
  const ticket = transfer()
  useRepository(db)
  if (mode === 'account' && !(await db.table('settings').get('local')))
    throw Error('Account workspace not available on this device.')
  update({
    mode,
    owner: current ?? ticket?.owner,
    hasLocal,
    enabled: current?.enabled ?? !!ticket,
    transferring: !!ticket,
    pending: !!ticket,
    ...(ticket && { status: 'Sync failed', error: 'Transfer interrupted. Retry or export a ZIP.' }),
  })
}

async function hasPending(db: Repository) {
  return !!(
    (await db.table('pending').count()) ||
    (await db
      .table('workspaces')
      .filter((row) => !!(row.draft?.text || row.draft?.image))
      .first())
  )
}
function workspaces(entries: { id: string; name: string }[]) {
  return entries.map(({ id, name }) => ({ id, name: `${name} · ${id.slice(0, 6)}` }))
}
async function cached(db: Repository) {
  const rows = await db.table('workspaces').toArray()
  const roots = await db
    .table('canvases')
    .bulkGet(rows.map(({ id, rootCanvasId }) => [id, rootCanvasId]))
  return rows.map(({ id }, i) => ({ id, name: roots[i].name }))
}
function lock<T>(db: Repository, action: () => Promise<T>): Promise<T> {
  return navigator.locks ? navigator.locks.request(db.name + ':sync', action) : action()
}
function failure(error: unknown) {
  const expired = error instanceof SessionExpired
  update({
    status: 'Sync failed',
    expired,
    error:
      error instanceof Error && !(error instanceof TypeError)
        ? error.message
        : 'Can’t reach your account. Check your connection and retry.',
  })
}
function schedule(pull = false) {
  if (session().mode !== 'account') return
  clearTimeout(timer)
  const { enabled, expired } = session()
  if (!pull) update({ pending: true })
  if (!enabled || !navigator.onLine) {
    update({
      status: enabled && session().pending ? 'Offline · Changes pending' : 'Saved on this device',
    })
    return
  }
  if (expired) return
  update({ status: 'Syncing' })
  timer = window.setTimeout(
    () => {
      void refresh(pull).catch(() => {})
    },
    pull ? 0 : 350,
  )
}
async function refresh(pull: boolean) {
  const { owner, enabled, mode } = session()
  if (!owner || !enabled || !navigator.onLine || session().expired) return
  const { signal } = controller
  if (running) await running
  if (signal.aborted) return
  const db = mode === 'account' ? repository : accountDB(owner)
  const sync = new Sync(db, owner.id, signal)
  update({ status: 'Syncing', error: undefined })
  try {
    running = lock(db, async () => {
      signal.throwIfAborted()
      await sync.flush()
      const active = session().active
      if (pull && active) {
        await sync.pull(active)
        await sync.flush()
        const entries = await sync.list()
        update({ workspaces: workspaces(entries) })
      }
      const pending = await hasPending(db)
      const conflict = !!(await db.table('settings').get('conflict'))
      signal.throwIfAborted()
      if (active && sync.changed.has(active)) {
        queue.publish()
        const s = get()
        if (!s.editing && !s.panel && !s.savingCapture && !s.importing && !queue.jobs.length) {
          location.reload()
          return
        }
        set({ remote: true })
      }
      update({
        pending,
        conflict,
        status: pending || queue.jobs.length ? 'Saved on this device' : 'Synced',
      })
    })
    await running
  } catch (error) {
    if (signal.aborted) return
    failure(error)
    throw error
  } finally {
    running = undefined
    if (db !== repository) db.close()
  }
}

export async function enterAccount(user: Owner, save: boolean) {
  const owner = { id: user.id, email: user.email }
  const { signal } = controller
  const prior = device()
  let ticket = transfer()
  if ((prior && prior.id !== user.id) || (ticket && ticket.owner.id !== user.id))
    throw Error('Sign out of the previous account first. No notes have been transferred.')
  await settled()
  signal.throwIfAborted()
  const enabled = prior?.enabled ?? true
  if (save && !ticket) {
    if (!enabled || repository.privateCache) throw Error('Turn on sync before importing.')
    ticket = { owner, source: get().canvas!.workspaceId, target: uid() }
    sessionStorage.setItem(transferKey, JSON.stringify(ticket))
  }
  if (ticket && (ticket.source !== get().canvas?.workspaceId || !enabled))
    throw Error('Return to the original workspace and turn on sync before retrying.')
  set({ restoring: true })
  if (ticket) update({ transferring: true, owner, enabled, pending: true })
  update({ expired: false, status: 'Syncing', error: undefined })
  const db = accountDB(owner)
  try {
    await lock(db, async () => {
      signal.throwIfAborted()
      const sync = new Sync(db, owner.id, signal)
      const prefs = await db.table('settings').get('local')
      if (enabled && (navigator.onLine || !prefs)) {
        if (ticket) {
          await sync.import(repository, ticket)
          await selectWorkspace(db, ticket.target)
        } else {
          const entries = await sync.list()
          if (!prefs && entries.length) {
            await sync.pull(entries[0].id)
            await selectWorkspace(db, entries[0].id)
          } else if (!prefs) await db.load()
        }
      } else if (ticket || !prefs) throw Error('Go online to load your account.')
      signal.throwIfAborted()
      await settled()
      signal.throwIfAborted()
      localStorage.setItem(accountKey, JSON.stringify({ ...owner, enabled }))
      if (ticket) {
        await repository.table('settings').delete('transfer:' + ticket.target)
        signal.throwIfAborted()
        sessionStorage.removeItem(transferKey)
        if (session().mode === 'guest') sessionStorage.removeItem(guestKey)
      }
      navigate('account')
    })
  } catch (error) {
    set({ restoring: false })
    if (!signal.aborted) failure(error)
    throw error
  } finally {
    db.close()
  }
}
export async function retry() {
  const ticket = transfer()
  if (ticket) return enterAccount(ticket.owner, true)
  await settled()
  if (!navigator.onLine) throw Error('Go online to finish syncing.')
  await refresh(true)
}
export async function switchWorkspace(id: string) {
  const { signal } = controller
  await settled()
  const { owner, enabled, active, workspaces } = session()
  if (!owner || active === id || !workspaces.some((item) => item.id === id)) return
  set({ restoring: true })
  try {
    await lock(repository, async () => {
      signal.throwIfAborted()
      if (enabled && navigator.onLine) await new Sync(repository, owner.id, signal).pull(id)
      signal.throwIfAborted()
      await selectWorkspace(repository, id)
      signal.throwIfAborted()
      queue.publish()
      navigate('account')
    })
  } finally {
    set({ restoring: false })
  }
}
export async function setSync(enabled: boolean) {
  const current = device()
  if (!current || current.id !== session().owner?.id) throw Error('Sign in again before syncing.')
  stop()
  localStorage.setItem(accountKey, JSON.stringify({ ...current, enabled }))
  update({ enabled, status: 'Saved on this device', error: undefined })
  if (enabled) await retry()
}

function leaveAccount() {
  stop()
  sessionStorage.removeItem(transferKey)
  if (session().mode !== 'account') {
    update({
      owner: undefined,
      enabled: false,
      expired: false,
      pending: false,
      workspaces: [],
      transferring: false,
      error: undefined,
      conflict: false,
    })
    return
  }
  repository.close()
  sessionStorage.removeItem(guestKey)
  navigate('guest')
}
export async function signOut(discard: boolean, revoke: () => Promise<void>) {
  const { owner, mode } = session()
  if (!owner) return
  await settled()
  stop()
  const db = mode === 'account' ? repository : accountDB(owner)
  try {
    await lock(db, async () => {
      if (!discard && ((await hasPending(db)) || transfer())) {
        update({ pending: true })
        throw Error(
          'There are unsynced changes. Finish syncing or export a ZIP before signing out.',
        )
      }
      await revoke()
      localStorage.removeItem(accountKey)
      const ticket = transfer()
      if (ticket) await repository.table('settings').delete('transfer:' + ticket.target)
      try {
        await db.delete()
      } finally {
        leaveAccount()
      }
    })
  } finally {
    if (db !== repository) db.close()
  }
}

function checkDevice(event?: StorageEvent) {
  const current = device()
  const { owner, mode, enabled, transferring } = session()
  if (transferring && !current && !event?.oldValue) return
  if (owner && current?.id !== owner.id) {
    set({ restoring: false })
    return leaveAccount()
  }
  if (!current) return
  if (transferring && enabled !== current.enabled) {
    stop()
    set({ restoring: false })
    update({
      enabled: current.enabled,
      status: 'Sync failed',
      error: 'Sync settings changed in another tab.',
    })
    return
  }
  if (enabled !== current.enabled || !owner) {
    stop()
    update({
      owner: current,
      enabled: current.enabled,
      status: 'Saved on this device',
      error: undefined,
    })
    if (mode === 'account') schedule(true)
  }
}
export function startSession() {
  window.addEventListener('storage', (event) => {
    if (event.key === accountKey) checkDevice(event)
  })
  window.addEventListener('pageshow', () => checkDevice())
  const { mode, owner, transferring } = session()
  if (!owner || transferring) return
  if (mode === 'account') {
    repository.changed = () => schedule()
    window.addEventListener('online', () => schedule(true))
    window.addEventListener('offline', () => {
      stop()
      schedule(true)
    })
    window.addEventListener('focus', () => schedule(true))
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) schedule(true)
    })
  }
  const db = mode === 'account' ? repository : accountDB(owner)
  void (async () => {
    try {
      const pending = await hasPending(db)
      const entries = await cached(db)
      const conflict = !!(await db.table('settings').get('conflict'))
      update({
        pending,
        conflict,
        workspaces: workspaces(entries),
        active: mode === 'account' ? get().canvas!.workspaceId : undefined,
      })
      if (mode === 'account') schedule(true)
    } catch (error) {
      failure(error)
    } finally {
      if (db !== repository) db.close()
    }
  })()
}
