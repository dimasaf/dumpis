import Dexie from 'dexie'
import { uid } from '../domain/model'
import { Repository } from './repository'

export const guestKey = 'loosely-guest'
export const modeKey = 'loosely-mode'
export const transferKey = 'loosely-transfer'
export const accountKey = 'loosely-account'
export type Owner = { id: string; email: string }
export type Device = Owner & { enabled: boolean }
export type Transfer = { owner: Owner; source: string; target: string }
export const device = (): Device | null => JSON.parse(localStorage.getItem(accountKey) ?? 'null')
export const transfer = (): Transfer | null =>
  JSON.parse(sessionStorage.getItem(transferKey) ?? 'null')
export const accountDB = (owner: Owner) => new Repository(`loosely-account:${owner.id}`, true)
const prefix = guestKey + ':'
const week = 7 * 24 * 60 * 60 * 1000

// A sessionStorage copy inherited via window.open must not grant access to the opener's notebook.
function claim(name: string) {
  const held = Promise.withResolvers<boolean>()
  void navigator.locks
    .request(name, { ifAvailable: true }, (lock) => {
      held.resolve(!!lock)
      if (lock) return Promise.race([])
    })
    .catch(held.reject)
  return held.promise
}
async function cleanup() {
  const cutoff = Date.now() - week
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(prefix) || Number(localStorage.getItem(key)) > cutoff) continue
    await navigator.locks.request(key, { ifAvailable: true }, async (lock) => {
      if (!lock || Number(localStorage.getItem(key)) > cutoff) return
      await Dexie.delete(key)
      localStorage.removeItem(key)
    })
  }
}
export async function profile() {
  const hasLocal = await Dexie.exists('loosely')
  const current = device()
  const preferred = sessionStorage.getItem(modeKey)
  const mode =
    preferred === 'guest'
      ? 'guest'
      : preferred === 'local' && hasLocal
        ? 'local'
        : current
          ? 'account'
          : hasLocal
            ? 'local'
            : 'guest'
  let guest = sessionStorage.getItem(guestKey)
  if (
    guest &&
    (!guest.startsWith(prefix) ||
      (navigator.locks ? !(await claim(guest)) : window.opener && !history.state?.guest))
  ) {
    guest = null
    sessionStorage.removeItem(guestKey)
    sessionStorage.removeItem(transferKey)
  }
  if (!guest && mode === 'guest') {
    guest = prefix + uid()
    if (navigator.locks) await claim(guest)
    sessionStorage.setItem(guestKey, guest)
  }
  if (guest) {
    if (navigator.locks) {
      const touch = () => {
        try {
          localStorage.setItem(guest!, String(Date.now()))
        } catch {
          // A full localStorage must not block access to a live guest notebook.
        }
      }
      touch()
      document.addEventListener('visibilitychange', touch)
    } else history.replaceState({ guest }, '')
  }
  if (navigator.locks)
    void cleanup().catch(() => {
      // Expired storage can be collected at the next startup.
    })
  sessionStorage.setItem(modeKey, mode)
  const db =
    mode === 'account' ? accountDB(current!) : new Repository(mode === 'guest' ? guest! : 'loosely')
  return { mode, current, hasLocal, db } as const
}
