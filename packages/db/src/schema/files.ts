import type { FolderKind } from '@repo/core'
import { sql } from 'drizzle-orm'
import {
  bigint,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { organization, user } from './auth'
import { project } from './projects'

// Project files (docs/adr/0006-fichiers.md). The database keeps the metadata;
// the bytes are on the storage (@repo/storage), at a key computed from the
// folders and the name (storageKey in @repo/core), never stored here.

const owners = {
  organizationId: text('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => project.id, { onDelete: 'cascade' }),
}

/** No folder: the project's own root. */
const ROOT = sql.raw(`'00000000-0000-0000-0000-000000000000'::uuid`)

/** A folder of a project; the default ones carry their kind (Livrables: seen by guests). */
export const projectFolder = pgTable(
  'project_folder',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...owners,
    parentId: uuid('parent_id'),
    name: text('name').notNull(),
    /** One of FOLDER_KINDS for the default folders, null for the others. */
    kind: text('kind').$type<FolderKind>(),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    /** In the trash with what it holds; deleted for good after TRASH_RETENTION_DAYS. */
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedBy: text('deleted_by').references(() => user.id, { onDelete: 'set null' }),
  },
  (table) => [
    foreignKey({ columns: [table.parentId], foreignColumns: [table.id] }).onDelete('cascade'),
    index('project_folder_project_id_idx').on(table.projectId),
    // One name per place, whatever its case (disks of Windows and macOS ignore it).
    uniqueIndex('project_folder_name_idx')
      .on(table.projectId, sql`coalesce(${table.parentId}, ${ROOT})`, sql`lower(${table.name})`)
      .where(sql`${table.deletedAt} is null`),
    uniqueIndex('project_folder_kind_idx')
      .on(table.projectId, table.kind)
      .where(sql`${table.kind} is not null`),
  ],
)

/** A file of a project: its current name and place; its contents are its versions. */
export const projectFile = pgTable(
  'project_file',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...owners,
    folderId: uuid('folder_id').references(() => projectFolder.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** Number of the current version (the latest). */
    version: integer('version').notNull().default(1),
    size: bigint('size', { mode: 'number' }).notNull(),
    contentType: text('content_type').notNull(),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: text('updated_by').references(() => user.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedBy: text('deleted_by').references(() => user.id, { onDelete: 'set null' }),
  },
  (table) => [
    index('project_file_project_id_idx').on(table.projectId),
    uniqueIndex('project_file_name_idx')
      .on(table.projectId, sql`coalesce(${table.folderId}, ${ROOT})`, sql`lower(${table.name})`)
      .where(sql`${table.deletedAt} is null`),
  ],
)

/** One version of a file's contents, with its fingerprint. Never changed once written. */
export const fileVersion = pgTable(
  'file_version',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...owners,
    fileId: uuid('file_id')
      .notNull()
      .references(() => projectFile.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    /** The file's name when this version was current (its key under .versions). */
    name: text('name').notNull(),
    size: bigint('size', { mode: 'number' }).notNull(),
    contentType: text('content_type').notNull(),
    sha256: text('sha256').notNull(),
    uploadedBy: text('uploaded_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('file_version_number_idx').on(table.fileId, table.number)],
)
