import { bigint, boolean, integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { organization } from './auth'

/**
 * Business settings of an organization, set by its admins (@repo/core
 * ValidationSettings). Apart from Better Auth's `organization` table, which is
 * generated. A missing row means the defaults.
 */
export const organizationSettings = pgTable('organization_settings', {
  organizationId: text('organization_id')
    .primaryKey()
    .references(() => organization.id, { onDelete: 'cascade' }),
  /** The direction approves each project launch. */
  launchApproval: boolean('launch_approval').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
})

/** The storage drivers an organization can choose (the disk of the server, S3, WebDAV). */
export const STORAGE_DRIVERS = ['local', 's3', 'webdav'] as const
export type StorageDriver = (typeof STORAGE_DRIVERS)[number]

/**
 * What a driver needs apart from its secret: the address, the bucket, the user.
 * The secret (S3 secret key, WebDAV password) is kept encrypted, apart from it.
 */
export type StorageSettings = Record<string, string | boolean | undefined>

/**
 * Where an organization keeps its files. A missing row means the server's disk
 * (or what the host imposes in the environment). A change of storage with
 * files already stored is a migration: the worker copies them to the `target_*`
 * storage, then `target_*` becomes the active one. The old files are never deleted.
 */
export const organizationStorage = pgTable('organization_storage', {
  organizationId: text('organization_id')
    .primaryKey()
    .references(() => organization.id, { onDelete: 'cascade' }),
  driver: text('driver').$type<StorageDriver>().notNull().default('local'),
  config: jsonb('config').$type<StorageSettings>().notNull().default({}),
  /** Encrypted (`encryptSecret`): never sent to the browser, never logged. */
  secret: text('secret'),
  /** Raised at each switch: the API and the worker rebuild their driver when it changes. */
  version: integer('version').notNull().default(1),
  /** `migrating`: files are being copied, nothing can be changed or uploaded. */
  status: text('status').$type<'active' | 'migrating'>().notNull().default('active'),
  targetDriver: text('target_driver').$type<StorageDriver>(),
  targetConfig: jsonb('target_config').$type<StorageSettings>(),
  targetSecret: text('target_secret'),
  progressFiles: integer('progress_files').notNull().default(0),
  totalFiles: integer('total_files').notNull().default(0),
  progressBytes: bigint('progress_bytes', { mode: 'number' }).notNull().default(0),
  totalBytes: bigint('total_bytes', { mode: 'number' }).notNull().default(0),
  /** Why the last migration stopped (the old storage stays in use). */
  error: text('error'),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
})
