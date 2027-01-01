import { Pool, type PoolClient } from 'pg'

export function database() {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) throw Error('DATABASE_URL is required.')
  const db = new Pool({ connectionString, connectionTimeoutMillis: 5000 })
  db.on('error', () => console.error('PostgreSQL connection lost.'))
  return db
}

export async function transaction<T>(db: Pool, write: (tx: PoolClient) => Promise<T>) {
  const tx = await db.connect()
  try {
    await tx.query('BEGIN')
    const result = await write(tx)
    await tx.query('COMMIT')
    return result
  } catch (error) {
    await tx.query('ROLLBACK')
    throw error
  } finally {
    tx.release()
  }
}

export async function purge(db: Pool) {
  await db.query(`DELETE FROM originals WHERE expires_at <= now();
    DELETE FROM workspaces WHERE revision = 0 AND updated_at <= now() - interval '24 hours'
      AND NOT EXISTS (SELECT FROM originals WHERE workspace = workspaces.id AND owner = workspaces.owner);
    DELETE FROM verification WHERE "expiresAt" <= now();
    DELETE FROM session WHERE "expiresAt" <= now()`)
}
