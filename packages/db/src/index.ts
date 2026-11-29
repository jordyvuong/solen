import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema/index'

export * as schema from './schema/index'
export { createDatabaseIfMissing, runMigrations } from './migrate'
export { purgeTrashedFiles, purgeTrashedProjects } from './maintenance'

export function createDb(url: string) {
  const client = postgres(url)
  const db = drizzle({ client, schema, casing: 'snake_case' })
  return { db, client }
}

export type Database = ReturnType<typeof createDb>['db']
