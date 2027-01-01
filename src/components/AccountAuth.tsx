import { useEffect, useRef, useState } from 'react'
import { EnvelopeSimpleIcon, EyeIcon, EyeSlashIcon, GoogleLogoIcon } from '@phosphor-icons/react'
import { auth, currentAccount, VerificationRequired } from '../account/auth'
import type { Account } from '../../shared/sync'

type Step = 'choose' | 'google' | 'login' | 'register' | 'verify' | 'forgot' | 'sent'

function RegistrationPassword({ confirm = false }) {
  const [visible, show] = useState(false)
  const name = confirm ? 'confirmPassword' : 'password'
  const Icon = visible ? EyeSlashIcon : EyeIcon
  return (
    <div className="registration-password">
      <label htmlFor={name}>{confirm ? 'Confirm password' : 'Password'}</label>
      <input
        id={name}
        name={name}
        required
        type={visible ? 'text' : 'password'}
        autoComplete="new-password"
        maxLength={128}
        placeholder={confirm ? undefined : 'At least 8 characters'}
      />
      <button
        type="button"
        className="icon"
        aria-label={`${visible ? 'Hide' : 'Show'} ${confirm ? 'password confirmation' : 'password'}`}
        onClick={() => show(!visible)}
      >
        <Icon size={18} aria-hidden />
      </button>
    </div>
  )
}

type Props = {
  owner?: Pick<Account, 'id' | 'email'>
  onSuccess: (user: Account) => Promise<void>
}

export function AccountAuth({ owner, onSuccess }: Props) {
  const callbackURL = location.origin + '/?auth=done'
  const [step, setStep] = useState<Step>('choose')
  const [email, setEmail] = useState(owner?.email ?? '')
  const [error, report] = useState('')
  const [busy, setBusy] = useState(false)
  const [resent, setResent] = useState(false)
  const channel = useRef<BroadcastChannel | null>(null)
  const form = useRef<HTMLFieldSetElement>(null)
  useEffect(() => () => channel.current?.close(), [])

  function go(next: Step) {
    channel.current?.close()
    report('')
    setResent(false)
    setStep(next)
  }
  async function run(action: () => Promise<void>) {
    setBusy(true)
    report('')
    try {
      await action()
    } catch (e) {
      if (e instanceof VerificationRequired) go('verify')
      else report(e instanceof Error ? e.message : 'Could not sign in. Try again.')
    } finally {
      setBusy(false)
    }
  }
  async function complete(id?: string) {
    const user = await currentAccount()
    if (owner && owner.id !== user.id) throw Error(`Sign in as ${owner.email} to continue.`)
    if (id ? user.id !== id : user.email.toLowerCase() !== email.trim().toLowerCase())
      throw Error('The signed-in account changed. Please sign in again.')
    // Closing the dialog cancels consent, even if authentication completes later.
    if (form.current) await onSuccess(user)
  }
  function google() {
    go('google')
    const state = crypto.randomUUID()
    const result = new BroadcastChannel('sign-in:' + state)
    channel.current = result
    result.onmessage = ({ data }) => {
      go('choose')
      if (data.error) report(data.error)
      else void run(() => complete(data.id))
    }
    // No opener: the new tab must not inherit this tab’s guest session.
    window.open('/?auth=google&state=' + state, '_blank', 'popup,noopener,width=520,height=680')
  }
  const registration = step === 'register'
  const forgot = step === 'forgot'
  return (
    <fieldset ref={form} disabled={busy} className="account-stack" aria-busy={busy}>
      {step === 'choose' ? (
        <>
          <button className="nav account-choice" onClick={google}>
            <GoogleLogoIcon /> Continue with Google
          </button>
          <button className="nav account-choice" onClick={() => go('login')}>
            <EnvelopeSimpleIcon /> Email and password
          </button>
        </>
      ) : step === 'google' ? (
        <>
          <p role="status">
            Finish signing in with Google in the new window. If it didn’t open, allow pop-ups and
            try again.
          </p>
          <button className="nav" onClick={() => go('choose')}>
            Cancel
          </button>
        </>
      ) : step === 'verify' ? (
        <>
          <p role="status">
            {resent ? 'Verification email requested.' : 'Check your email.'} Open the link sent to{' '}
            <strong>{email}</strong>, then return to this tab.
          </p>
          <button className="save" onClick={() => void run(() => complete())}>
            I’ve verified my email
          </button>
          <button
            className="nav"
            onClick={() =>
              void run(async () => {
                await auth('send-verification-email', { email, callbackURL })
                setResent(true)
              })
            }
          >
            Resend verification email
          </button>
        </>
      ) : step === 'sent' ? (
        <p role="status">
          If an account exists for {email}, you’ll receive a password reset link. Keep this tab open
          and return here to sign in.
        </p>
      ) : (
        <form
          key={step}
          onSubmit={(event) => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            const password = String(data.get('password'))
            if (registration) {
              if (password.length < 8) return report('Password must be at least 8 characters.')
              if (password !== data.get('confirmPassword')) return report('Passwords do not match.')
            }
            void run(async () => {
              if (forgot) {
                await auth('request-password-reset', {
                  email,
                  redirectTo: location.origin + '/?auth=reset',
                })
                go('sent')
              } else if (registration) {
                await auth('sign-up/email', {
                  email,
                  password,
                  name: email.split('@')[0],
                  callbackURL,
                })
                go('verify')
              } else {
                await auth('sign-in/email', { email, password, callbackURL })
                await complete()
              }
            })
          }}
        >
          <label>
            Email
            <input
              autoFocus={!owner && (!email || forgot)}
              required
              type="email"
              name="email"
              value={email}
              readOnly={!!owner}
              autoComplete="username"
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          {registration && (
            <div className="account-stack" onInput={() => report('')}>
              <RegistrationPassword />
              <RegistrationPassword confirm />
            </div>
          )}
          {step === 'login' && (
            <label>
              Password
              <input
                autoFocus={!!owner || !!email}
                required
                type="password"
                name="password"
                autoComplete="current-password"
                minLength={8}
                maxLength={128}
              />
            </label>
          )}
          <div className="account-actions">
            {step === 'login' && !owner && (
              <button type="button" onClick={() => go('register')}>
                Create account
              </button>
            )}
            {step === 'login' && (
              <button type="button" onClick={() => go('forgot')}>
                Forgot password?
              </button>
            )}
            <button className="save">
              {forgot ? 'Send reset link' : registration ? 'Create account' : 'Sign in'}
            </button>
          </div>
        </form>
      )}
      {busy && (
        <p role="status" className="muted">
          Please wait…
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {step !== 'choose' && step !== 'google' && (
        <button className="nav muted" onClick={() => go(step === 'login' ? 'choose' : 'login')}>
          {step === 'login' ? 'Other sign-in options' : 'Back to sign in'}
        </button>
      )}
    </fieldset>
  )
}
