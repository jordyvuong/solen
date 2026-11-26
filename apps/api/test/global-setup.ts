import { createDatabaseIfMissing, runMigrations } from '@repo/db'
import { TEST_DATABASE_URL } from './env'

/** Creates the test database if needed and applies every migration once per run. */
export default async function setup() {
  await createDatabaseIfMissing(TEST_DATABASE_URL)
  await runMigrations(TEST_DATABASE_URL)
}
