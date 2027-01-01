import { useEffect, useState } from 'react'
import { auth, currentAccount } from '../account/auth'
import '../styles/account.css'

function ResetPassword({ token }: { token: string }) {
  const [busy, setBusy] = useState(false)
  const [error, report] = useState('')
  const [done, finish] = useState(false)
  if (!token)
    return <p role="alert">This link is invalid or expired. Request another reset link.</p>
  if (done) return <p role="status">Password changed. Return to your original tab to sign in.</p>
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault()
        const newPassword = String(new FormData(event.currentTarget).get('password'))
        setBusy(true)
        report('')
        try {
          await auth('reset-password', { token, newPassword })
          finish(true)
        } catch (e) {
          report(e instanceof Error ? e.message : 'Could not reset your password.')
        } finally {
          setBusy(false)
        }
      }}
    >
      <h1>Reset password</h1>
      <label>
        New password
        <input
          autoFocus
          required
          type="password"
          name="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={128}
          placeholder="At least 8 characters"
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="save" disabled={busy}>
        {busy ? 'Resetting…' : 'Reset password'}
      </button>
    </form>
  )
}

async function google(state: string) {
  const callbackURL = `${location.origin}/?auth=done&state=${encodeURIComponent(state)}`
  const { url } = await auth('sign-in/social', {
    provider: 'google',
    callbackURL,
    errorCallbackURL: callbackURL,
    disableRedirect: true,
  })
  if (new URL(url).origin !== 'https://accounts.google.com')
    throw Error('Google sign-in is unavailable.')
  location.replace(url)
}

export function AccountCallback() {
  const [params] = useState(() => new URLSearchParams(location.search))
  const action = params.get('auth')
  const [message, show] = useState('Signing in…')
  useEffect(() => {
    history.replaceState(null, '', '/?auth=' + action)
    if (action === 'reset') return
    const state = params.get('state')
    const success = action === 'done' && !params.has('error')
    if (!state) {
      show(
        success
          ? 'Email verified. Return to your original tab to finish signing in.'
          : 'This link is invalid or expired. Request another verification email.',
      )
      return
    }
    // Only the tab that opened this sign-in can act on its result.
    function notify(result: { id: string } | { error: string }) {
      const channel = new BroadcastChannel('sign-in:' + state)
      channel.postMessage(result)
      channel.close()
      show('Return to your original tab to continue.')
      window.close()
    }
    if (action === 'google') {
      void google(state).catch((e) => notify({ error: e.message }))
    } else if (success) {
      void currentAccount().then(
        ({ id }) => notify({ id }),
        () => notify({ error: 'Could not verify Google sign-in. Please try again.' }),
      )
    } else notify({ error: 'Google sign-in was cancelled or failed. Please try again.' })
  }, [action, params])
  return (
    <main className="surface account-callback">
      <section className="panel dialog account">
        {action === 'reset' ? (
          <ResetPassword token={params.get('token') ?? ''} />
        ) : (
          <p role="status">{message}</p>
        )}
      </section>
    </main>
  )
}
