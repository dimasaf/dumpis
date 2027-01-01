import { readdir, readFile } from 'node:fs/promises'
import type { Pool } from 'pg'
import { database, transaction } from './database'

export async function migrate(db: Pool) {
  const directory = `${import.meta.dir}/migrations`
  const files = (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort()
  await transaction(db, async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext('dumpis:migrations'))")
    await tx.query('CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY)')
    const applied = await tx.query<{ name: string }>('SELECT name FROM migrations ORDER BY name')
    if (applied.rows.some(({ name }, index) => files[index] !== name)) {
      throw Error('Unexpected migration history. Check the deployment version.')
    }
    for (const name of files.slice(applied.rows.length)) {
      await tx.query(await readFile(`${directory}/${name}`, 'utf8'))
      await tx.query('INSERT INTO migrations (name) VALUES ($1)', [name])
    }
  })
}

if (import.meta.main) {
  const db = database()
  try {
    await migrate(db)
  } catch {
    console.error('Migration failed. Check the database, role and migration history.')
    process.exitCode = 1
  } finally {
    await db.end()
  }
}
