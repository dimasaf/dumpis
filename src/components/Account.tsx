import { useState } from 'react'
import { ArchiveIcon, CloudIcon, UserCircleIcon } from '@phosphor-icons/react'
import { auth, deleteAccount } from '../account/auth'
import {
  enterAccount,
  openGuest,
  openLocal,
  retry,
  setSync,
  signOut,
  switchWorkspace,
  useSession,
} from '../account/session'
import { hasWork, open, useBoard } from '../state/workspace'
import { AccountAuth } from './AccountAuth'
import '../styles/account.css'

function Consent({ transfer, local }: { transfer: boolean; local: boolean }) {
  return (
    <div className="account-stack">
      <p>
        {transfer
          ? local
            ? 'A copy of this local notebook will sync to your account as a separate workspace. The original stays on this device.'
            : 'Your notes and images in this tab will be saved to your account and synced across devices.'
          : 'Sign in to sync private workspaces across devices and keep an offline copy here.'}
      </p>
      {local && !transfer && <p>Your local notebook won’t be uploaded.</p>}
      <p className="muted account-detail">
        Sync includes notes, connections, layout and original images. Unsent drafts stay on this
        device. {transfer && !local && 'Keep this tab open until sync finishes.'}
      </p>
      <p className="muted account-detail">
        1 GiB per account · 20 MiB per image · 16 MiB per workspace excluding images. Deleting your
        account removes live data immediately. External backups follow the operator’s policy.
      </p>
    </div>
  )
}

function Export() {
  return (
    <button onClick={() => open('backup')}>
      <ArchiveIcon /> Export ZIP
    </button>
  )
}

type Page = 'home' | 'upload' | 'signin' | 'logout' | 'reauth' | 'delete'

export function Account() {
  const {
    mode,
    owner,
    enabled,
    hasLocal,
    status,
    pending,
    expired,
    transferring,
    workspaces,
    active,
    error,
    conflict,
  } = useSession()
  const draft = useBoard((s) => !!(s.draft.text || s.draft.image))
  const [page, setPage] = useState<Page>('home')
  const [verified, setVerified] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, report] = useState('')
  const local = mode === 'local'
  const guest = mode === 'guest'
  const work = (guest || local) && hasWork()
  const transfer = page === 'upload' || (!owner && guest && work)
  const discard = pending || transferring

  function go(next: Page) {
    report('')
    setPage(next)
  }
  async function run(action: () => Promise<void>) {
    setBusy(true)
    report('')
    try {
      await action()
    } catch (e) {
      report(e instanceof Error ? e.message : 'Unable to complete this action. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  async function leave(revoke: () => Promise<void>) {
    await signOut(page === 'delete' || discard, revoke)
    open()
  }
  const cancel = <button onClick={() => go('home')}>Cancel</button>
  const signIn = <button onClick={() => go('signin')}>Sign in again</button>
  const navigation = (
    <footer className="account-actions">
      {!guest && <button onClick={() => void run(openGuest)}>Use guest session</button>}
      {hasLocal && !local && (
        <button onClick={() => void run(openLocal)}>Open local notebook</button>
      )}
      <Export />
    </footer>
  )

  function content() {
    if (transferring && page !== 'logout') {
      return (
        <>
          <h2>{status}</h2>
          <p>Keep this tab open. Your workspace isn’t fully saved to your account yet.</p>
          {error && <p role="alert">{error}</p>}
          {expired && owner && (
            <AccountAuth owner={owner} onSuccess={(user) => run(() => enterAccount(user, false))} />
          )}
          <div className="account-actions">
            <Export />
            {owner && status !== 'Syncing' && (
              <button onClick={() => go('logout')}>Sign out</button>
            )}
            {!expired && status !== 'Syncing' && (
              <button className="save" onClick={() => void run(retry)}>
                Retry
              </button>
            )}
          </div>
        </>
      )
    }
    if (!owner || transfer)
      return (
        <>
          <h2>{owner ? `Save to ${owner.email}` : transfer ? 'Sign in & save' : 'Sign in'}</h2>
          <Consent transfer={transfer} local={local} />
          {owner ? (
            <div className="account-actions">
              {cancel}
              <button className="save" onClick={() => void run(() => enterAccount(owner, true))}>
                Save to account
              </button>
            </div>
          ) : (
            <AccountAuth key={page} onSuccess={(user) => run(() => enterAccount(user, transfer))} />
          )}
          {!owner &&
            local &&
            work &&
            (transfer ? (
              cancel
            ) : (
              <button className="nav" onClick={() => go('upload')}>
                Upload local notebook
              </button>
            ))}
          {!owner && navigation}
        </>
      )
    if (page === 'signin' || page === 'reauth')
      return (
        <>
          <h2>{page === 'reauth' ? 'Sign in again to delete your account' : 'Resume sync'}</h2>
          <p>Sign in as {owner.email}.</p>
          <AccountAuth
            owner={owner}
            onSuccess={async (user) => {
              if (page === 'signin') {
                await enterAccount(user, false)
                go('home')
              } else {
                setVerified(user.id)
                go('delete')
              }
            }}
          />
          <footer className="account-actions">
            {cancel}
            <Export />
          </footer>
        </>
      )
    if (page === 'logout')
      return (
        <>
          <h2>Sign out of {owner.email}?</h2>
          <p>
            All tabs on this device will lose account access. Your synced work stays in your
            account.
          </p>
          {discard && (
            <>
              <p role="alert">
                {transferring && 'This transfer will stop. '}
                Unsynced account changes or drafts will be lost. Export a ZIP before signing out.
              </p>
              <div className="account-actions">
                {expired ? (
                  signIn
                ) : (
                  <button onClick={() => void run(enabled ? retry : () => setSync(true))}>
                    {enabled ? 'Finish syncing' : 'Turn on sync and finish syncing'}
                  </button>
                )}
                <Export />
              </div>
              <p className="muted account-detail">
                Sync never includes drafts. Submit them in Quick capture or export them first. Each
                ZIP backs up only the open workspace.
              </p>
            </>
          )}
          <footer className="account-actions">
            {cancel}
            <button
              className={discard ? 'account-danger' : 'save'}
              onClick={() => void run(() => leave(() => auth('sign-out')))}
            >
              {discard ? 'Discard changes and sign out' : 'Sign out'}
            </button>
          </footer>
        </>
      )
    if (page === 'delete' && verified === owner.id)
      return (
        <>
          <h2>Delete {owner.email}?</h2>
          <p>
            This permanently deletes every workspace and original image in your account, discards
            unsynced changes and signs you out everywhere.
          </p>
          <p className="muted account-detail">
            Live data is removed immediately. External backups follow the server operator’s
            retention policy.
          </p>
          <div className="account-actions">
            <Export />
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void run(() => leave(() => deleteAccount(verified)))
            }}
          >
            <label>
              Type DELETE to confirm
              <input required autoFocus pattern="DELETE" title="Type DELETE" autoComplete="off" />
            </label>
            <div className="account-actions">
              <button type="button" onClick={() => go('home')}>
                Cancel
              </button>
              {problem && (
                <button type="button" onClick={() => go('reauth')}>
                  Sign in again
                </button>
              )}
              <button className="account-danger">Delete permanently</button>
            </div>
          </form>
        </>
      )
    return (
      <>
        <h2 className="row">
          <UserCircleIcon size={22} /> {owner.email}
        </h2>
        <div className="account-stack account-summary">
          <div className="account-actions">
            <span className="row" role="status">
              <CloudIcon /> {expired ? 'Session expired' : enabled ? status : 'Sync is off'}
            </span>
            {expired ? (
              signIn
            ) : (
              <button onClick={() => void run(() => setSync(!enabled))}>
                {enabled ? 'Turn off sync' : 'Turn on sync'}
              </button>
            )}
          </div>
          {!enabled && (
            <p>New changes stay on this device. Your synced work is still in your account.</p>
          )}
          {expired && (
            <p>
              Transfers are paused. Sign in again with this account to keep your pending changes.
            </p>
          )}
          {draft && <p>Your Quick capture draft is only on this device.</p>}
          {conflict && <p>Another device changed the same work. Both versions have been kept.</p>}
          {error && <p role="alert">{error}</p>}
          {enabled && !expired && (error || status === 'Sync failed') && (
            <button className="nav" onClick={() => void run(retry)}>
              Retry
            </button>
          )}
        </div>
        {mode === 'account' ? (
          <label>
            Workspace
            <select
              value={active}
              onChange={(e) => void run(() => switchWorkspace(e.target.value))}
            >
              {workspaces.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <>
            <button className="nav" onClick={() => void run(() => enterAccount(owner, false))}>
              Return to account workspace
            </button>
            {work && !expired && (
              <button
                className="nav account-choice"
                disabled={!enabled}
                onClick={() => go('upload')}
              >
                {local ? 'Upload local notebook' : 'Save this tab to account'}
              </button>
            )}
          </>
        )}
        {navigation}
        <div className="account-actions">
          <button onClick={() => go('logout')}>Sign out</button>
          <button className="account-danger" onClick={() => go('reauth')}>
            Delete account
          </button>
        </div>
      </>
    )
  }

  return (
    <fieldset
      disabled={busy || (transferring && status === 'Syncing')}
      aria-busy={busy}
      className="account-stack"
    >
      {content()}
      {busy && (
        <p role="status" className="muted">
          Please wait…
        </p>
      )}
      {problem && (!transferring || problem !== error) && <p role="alert">{problem}</p>}
    </fieldset>
  )
}
