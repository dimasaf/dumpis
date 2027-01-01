import type { Account } from '../../shared/sync'

const messages: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: 'Check your email and password, then try again.',
  USER_ALREADY_EXISTS: 'Try signing in or resetting your password instead.',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'Try signing in or resetting your password instead.',
  INVALID_TOKEN: 'This link is invalid or expired. Request a new one.',
  PROVIDER_NOT_FOUND: 'Google sign-in is unavailable. Use email and password instead.',
}

export class VerificationRequired extends Error {}

async function request(path: string, init?: RequestInit) {
  const response = await fetch('/api/' + path, { cache: 'no-store', ...init }).catch(() => {
    throw Error('Could not reach the account server. Check your connection and try again.')
  })
  if (response.status === 204) return
  if (response.status === 429) throw Error('Too many attempts. Wait a few minutes and try again.')
  if (path === 'account' && [401, 403].includes(response.status))
    throw Error('Sign in again to continue. If you just registered, verify your email first.')
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw Error('Account services are unavailable. Try again later.')
  const data = await response.json()
  if (!response.ok) {
    if (data?.code === 'EMAIL_NOT_VERIFIED') throw new VerificationRequired()
    throw Error(messages[data?.code] ?? 'Could not complete this request. Please try again.')
  }
  return data
}

export function auth(path: string, body: Record<string, string | boolean> = {}) {
  return request('auth/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function currentAccount(): Promise<Account> {
  const user = await request('account')
  if (!user?.id || !user.email) throw Error('Could not verify this account. Sign in again.')
  return user
}

export function deleteAccount(id: string) {
  return request('account', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', 'X-Account-Id': id },
    body: JSON.stringify({ confirmation: 'DELETE' }),
  })
}
