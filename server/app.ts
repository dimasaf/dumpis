import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { deleteCookie } from 'hono/cookie'
import { HTTPException } from 'hono/http-exception'
import type { Pool } from 'pg'
import type { Account, Push, Workspace, WorkspaceInfo } from '../shared/sync'
import { uuid } from '../src/storage/validate'
import { authentication, type Settings } from './auth'
import { deleteAccount, fileLimit, push, pushLimit, upload } from './workspaces'

const workspaces = '/api/workspaces'
const workspace = `${workspaces}/:id`
const file = `${workspace}/files/:asset`
const info = 'id, name, revision, updated_at AS "updatedAt"'
const authPaths = [
  '/sign-up/email',
  '/sign-in/email',
  '/sign-in/social',
  '/send-verification-email',
  '/request-password-reset',
  '/reset-password',
  '/sign-out',
].map((path) => `/api/auth${path}`)

function identifier(value: string) {
  if (!uuid(value)) throw new HTTPException(400)
  return value
}

export function createApp(db: Pool, settings: Settings) {
  const auth = authentication(db, settings)
  const app = new Hono<{
    Variables: { account: Account; device: { owner: string; sessionId: string } }
  }>()
  app.onError((error, c) => {
    const status = error instanceof HTTPException ? error.status : 500
    if (status === 500) console.error('Server request failed.')
    return c.json({ error: status }, status)
  })
  app.use('*', async (c, next) => {
    await next()
    if (c.req.path === '/api' || c.req.path.startsWith('/api/'))
      c.header('Cache-Control', 'private, no-store')
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('X-Frame-Options', 'DENY')
    c.header('Referrer-Policy', 'no-referrer')
    c.header('Cross-Origin-Resource-Policy', 'same-origin')
  })
  app.use('/api/*', async (c, next) => {
    if (
      c.req.method !== 'GET' &&
      c.req.method !== 'HEAD' &&
      c.req.header('Origin') !== settings.origin
    )
      throw new HTTPException(403)
    await next()
  })
  app.use('/api/auth/*', bodyLimit({ maxSize: 16 * 1024 }))
  app.on('POST', authPaths, async (c) => {
    const result = await auth.handler(c.req.raw)
    // The browser needs only the HTTP-only cookie, never a token in JavaScript.
    if (result.ok && c.req.path === '/api/auth/sign-in/email')
      return Response.json({ success: true }, { headers: result.headers })
    return result
  })
  app.on(
    'GET',
    ['/api/auth/callback/google', '/api/auth/verify-email', '/api/auth/reset-password/:token'],
    (c) => auth.handler(c.req.raw),
  )

  app.use('/api/*', async (c, next) => {
    const path = c.req.path
    if (path !== '/api/account' && path !== workspaces && !path.startsWith(`${workspaces}/`))
      return c.json({ error: 404 }, 404)
    const current = await auth.api.getSession({ headers: c.req.raw.headers })
    if (!current?.user.emailVerified) throw new HTTPException(401)
    const { id, email, name } = current.user
    if ((path !== '/api/account' || c.req.method !== 'GET') && c.req.header('X-Account-Id') !== id)
      throw new HTTPException(401)
    c.set('account', { id, email, name })
    c.set('device', { owner: id, sessionId: current.session.id })
    await next()
  })
  app.get('/api/account', (c) => c.json(c.var.account))
  app.delete('/api/account', bodyLimit({ maxSize: 1024 }), async (c) => {
    const request = await c.req.json<{ confirmation: string }>().catch(() => null)
    if (request?.confirmation !== 'DELETE') throw new HTTPException(400)
    await deleteAccount(db, c.var.device)
    const { name, attributes } = (await auth.$context).authCookies.sessionToken
    deleteCookie(c, name, { path: '/', secure: attributes.secure })
    return c.body(null, 204)
  })
  app.get(workspaces, async (c) => {
    const result = await db.query<WorkspaceInfo>(
      `SELECT ${info} FROM workspaces
      WHERE owner = $1 AND revision > 0 ORDER BY updated_at DESC`,
      [c.var.device.owner],
    )
    return c.json(result.rows)
  })
  app.get(workspace, async (c) => {
    const since = c.req.query('since')
    if (since !== undefined && !/^\d{1,10}$/.test(since)) throw new HTTPException(400)
    const result = await db.query<Workspace>(
      `SELECT ${info},
      CASE WHEN revision <> $3::bigint THEN snapshot END AS snapshot
      FROM workspaces WHERE owner = $1 AND id = $2 AND revision > 0`,
      [c.var.device.owner, identifier(c.req.param('id')), since ?? 0],
    )
    const row = result.rows[0]
    if (!row) throw new HTTPException(404)
    return row.snapshot ? c.json(row) : c.body(null, 204)
  })
  app.put(workspace, bodyLimit({ maxSize: pushLimit }), async (c) => {
    const body = await c.req.json<Push>().catch(() => null)
    if (!body) throw new HTTPException(400)
    return c.json(await push(db, c.var.device, identifier(c.req.param('id')), body))
  })
  app.put(file, bodyLimit({ maxSize: fileLimit }), async (c) => {
    const { id, asset } = c.req.param()
    const mime = c.req.header('Content-Type') ?? ''
    await upload(
      db,
      c.var.device,
      identifier(id),
      identifier(asset),
      mime,
      Buffer.from(await c.req.arrayBuffer()),
    )
    return c.body(null, 204)
  })
  app.get(file, async (c) => {
    const { id, asset } = c.req.param()
    const result = await db.query<{ mime: string; content: Buffer<ArrayBuffer> }>(
      `
      SELECT mime, content FROM originals
      WHERE owner = $1 AND workspace = $2 AND id = $3 AND expires_at IS NULL`,
      [c.var.device.owner, identifier(id), identifier(asset)],
    )
    if (!result.rowCount) throw new HTTPException(404)
    const { content, mime } = result.rows[0]
    return c.body(content, 200, { 'Content-Type': mime })
  })
  app.on('GET', ['/', '/capture', '/index.html', '/sw.js', '/assets/:filename'], async (c) => {
    const path = c.req.path
    if (path.startsWith('/assets/') && !/^\/assets\/[\w.-]+$/.test(path)) return c.notFound()
    const asset = Bun.file('dist' + (path === '/' || path === '/capture' ? '/index.html' : path))
    if (!(await asset.exists())) return c.notFound()
    return new Response(asset)
  })
  return app
}
