import { betterAuth } from 'better-auth'
import { createTransport } from 'nodemailer'
import type { Pool } from 'pg'

export type Settings = {
  origin: string
  secret: string
  google?: { clientId: string; clientSecret: string }
  send: (to: string, subject: string, url: string) => Promise<void>
}

const loopback = ['localhost', '127.0.0.1', '[::1]']

export function settings(): Settings {
  const required = (key: string) => {
    const value = process.env[key]
    if (!value) throw Error(`${key} is required.`)
    return value
  }
  const origin = required('BETTER_AUTH_URL')
  const url = new URL(origin)
  if (
    url.origin !== origin ||
    !(url.protocol === 'https:' || (url.protocol === 'http:' && loopback.includes(url.hostname)))
  ) {
    throw Error('BETTER_AUTH_URL must be an HTTPS origin, or loopback HTTP for development.')
  }
  const secret = required('BETTER_AUTH_SECRET')
  if (secret.length < 32) throw Error('BETTER_AUTH_SECRET must be at least 32 characters.')
  const host = required('SMTP_HOST')
  const port = Number(required('SMTP_PORT'))
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid SMTP_PORT.')
  const from = required('SMTP_FROM')
  const smtp = createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: !loopback.includes(host) && port !== 465,
    auth:
      process.env.SMTP_USER || process.env.SMTP_PASSWORD
        ? { user: required('SMTP_USER'), pass: required('SMTP_PASSWORD') }
        : undefined,
  })
  return {
    origin,
    secret,
    google:
      process.env.GOOGLE_CLIENT_ID || process.env.GOOGLE_CLIENT_SECRET
        ? { clientId: required('GOOGLE_CLIENT_ID'), clientSecret: required('GOOGLE_CLIENT_SECRET') }
        : undefined,
    async send(to, subject, url) {
      await smtp.sendMail({
        from,
        to,
        subject,
        text: `${subject}:\n\n${url}\n\nIf you didn't request this email, ignore it.`,
      })
    },
  }
}

export function authentication(db: Pool, { origin, secret, google, send }: Settings) {
  return betterAuth({
    baseURL: origin,
    secret,
    database: db,
    telemetry: { enabled: false },
    logger: { disabled: true },
    advanced: {
      ipAddress: { ipAddressHeaders: ['x-real-ip'] },
      useSecureCookies: origin.startsWith('https:'),
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax' },
    },
    rateLimit: {
      enabled: true,
      customRules: {
        '/sign-in/email': { window: 60, max: 10 },
        '/reset-password': { window: 60, max: 5 },
      },
    },
    session: { disableSessionRefresh: true },
    account: { accountLinking: { enabled: false }, encryptOAuthTokens: true },
    verification: { storeIdentifier: 'hashed' },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      resetPasswordTokenExpiresIn: 1800,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: ({ user, url }) => send(user.email, 'Reset your password', url),
    },
    emailVerification: {
      autoSignInAfterVerification: true,
      sendOnSignUp: true,
      sendOnSignIn: true,
      sendVerificationEmail: ({ user, url }) => send(user.email, 'Verify your email', url),
    },
    socialProviders: google
      ? {
          google: { ...google, prompt: 'select_account', disableIdTokenSignIn: true },
        }
      : {},
    user: {
      validateUserInfo({ source }) {
        if (source.method === 'oauth' && source.oauth?.profile?.email_verified !== true)
          return { error: 'unverified_email' }
      },
    },
    databaseHooks: {
      session: {
        create: {
          async after(session, ctx) {
            if (!ctx || !(ctx.path === '/sign-in/email' || ctx.path.startsWith('/callback/')))
              return
            const prior = await ctx.getSignedCookie(
              ctx.context.authCookies.sessionToken.name,
              secret,
            )
            if (!prior) return
            // Only a second sign-in as the same user may authorize deletion. Rotate the old session.
            await db.query(
              `WITH prior AS (
                DELETE FROM session WHERE token = $1 AND "userId" = $2 AND "expiresAt" > now() RETURNING id
              ) UPDATE session SET reauthenticated = true WHERE id = $3 AND EXISTS (SELECT FROM prior)`,
              [prior, session.userId, session.id],
            )
          },
        },
      },
    },
  })
}
