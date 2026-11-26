import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema'

export * as schema from './schema'
export { runMigrations } from './migrate'

export function createDb(url: string) {
  const client = postgres(url)
  const db = drizzle({ client, schema, casing: 'snake_case' })
  return { db, client }
}

export type Database = ReturnType<typeof createDb>['db']
