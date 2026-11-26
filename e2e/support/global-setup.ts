import { createDatabaseIfMissing, runMigrations } from '@repo/db'
import { E2E_DATABASE_URL } from './env'

export default async function globalSetup() {
  await createDatabaseIfMissing(E2E_DATABASE_URL)
  await runMigrations(E2E_DATABASE_URL)
}
