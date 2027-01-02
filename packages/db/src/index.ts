import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema/index'

export * as schema from './schema/index'
export type { SlackSource } from './schema/slack'
export {
  announceSlack,
  type SlackAnnouncement,
  type SlackAnnouncer,
  type SlackPoster,
} from './slack-announce'
export { createDatabaseIfMissing, runMigrations } from './migrate'
export { decryptSecret, encryptSecret } from './secrets'
export { backupAlertRecipients, backupState, recentBackupRuns, recordBackupRun } from './backups'
export {
  listStoredItems,
  migrateOrganizationStorage,
  StorageMigrationError,
} from './storage-migration'
export {
  createStorageResolver,
  fixedStorages,
  StorageMigratingError,
  storageHostFromEnv,
  storageSecretContext,
  toStorageConfig,
  type StorageHost,
  type StorageResolver,
  type StoredStorage,
} from './storages'
export {
  deleteFilesNow,
  deleteProjectsNow,
  deleteTasksNow,
  purgeTrashedFiles,
  purgeTrashedMeetings,
  deleteMeetingsNow,
  purgeTrashedProjects,
  purgeTrashedTasks,
  type Deleter,
  heldInTrash,
} from './maintenance'

export function createDb(url: string) {
  const client = postgres(url)
  const db = drizzle({ client, schema, casing: 'snake_case' })
  return { db, client }
}

export type Database = ReturnType<typeof createDb>['db']
