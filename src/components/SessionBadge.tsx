import { useSession } from '../account/session'
import { hasWork, open, useBoard } from '../state/workspace'

export function SessionBadge() {
  const { mode, owner, status, transferring, error, expired, conflict } = useSession()
  const work = useBoard(hasWork)
  const busy = useBoard((s) => s.savingCapture || !!s.importing)
  const saving = useBoard((s) => s.status !== 'Saved locally')
  return (
    <div className="session-badge">
      {mode === 'guest' && (
        <>
          <span>Guest · Notes disappear when you close this tab</span>
          <button disabled={busy} onClick={() => open('backup')}>
            Export ZIP
          </button>
        </>
      )}
      {mode === 'local' && <span>Local notebook</span>}
      {mode === 'account' && !saving && <span>{status}</span>}
      {transferring && (
        <span>{error ? 'Sync failed · Keep this tab open' : 'Saving · Keep this tab open'}</span>
      )}
      {conflict && <span>Conflicting edits preserved</span>}
      <button disabled={busy} onClick={() => open('account')}>
        {expired
          ? 'Sign in again'
          : transferring && error
            ? 'Retry'
            : owner
              ? 'Account and sync'
              : mode === 'guest' && work
                ? 'Sign in & save'
                : 'Sign in'}
      </button>
    </div>
  )
}
