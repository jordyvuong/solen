import { fileURLToPath } from 'node:url'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'

const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url))

/** Applies pending migrations (used by the production image, without drizzle-kit). */
export async function runMigrations(url: string) {
  const client = postgres(url, { max: 1, onnotice: () => {} })
  try {
    await migrate(drizzle({ client }), { migrationsFolder })
  } finally {
    await client.end()
  }
}

/** Creates the database named in `url` when it does not exist (tests, first install). */
export async function createDatabaseIfMissing(url: string) {
  const target = new URL(url)
  const name = decodeURIComponent(target.pathname.slice(1))
  const admin = new URL(url)
  admin.pathname = '/postgres'
  const client = postgres(admin.toString(), { max: 1, onnotice: () => {} })
  try {
    const [row] = await client`select 1 from pg_database where datname = ${name}`
    if (!row) await client.unsafe(`create database "${name.replaceAll('"', '""')}"`)
  } finally {
    await client.end()
  }
}
