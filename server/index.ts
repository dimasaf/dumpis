import { createApp } from './app'
import { settings } from './auth'
import { database, purge } from './database'
import { fileLimit } from './workspaces'

const db = database()
const app = createApp(db, settings())
try {
  await purge(db)
} catch {
  console.error('Failed to prepare the database. Check connectivity, permissions and migrations.')
  process.exit(1)
}
setInterval(
  () => {
    purge(db).catch(() => console.error('Temporary file cleanup failed.'))
  },
  60 * 60 * 1000,
)

Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  maxRequestBodySize: fileLimit,
  fetch: app.fetch,
})
