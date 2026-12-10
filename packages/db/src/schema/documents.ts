import type { DocumentBlock, DocumentKind, VersionStatus } from '@repo/core'
import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { organization, user } from './auth'
import { projectFile } from './files'
import { project } from './projects'

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
})

// Project documents (docs/adr/0008-documents.md): the cahier des charges, later the
// minutes. Written with a block editor in the browser; the server keeps the blocks.

const owners = {
  organizationId: text('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => project.id, { onDelete: 'cascade' }),
}

export const document = pgTable(
  'document',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...owners,
    kind: text('kind').$type<DocumentKind>().notNull(),
    title: text('title').notNull(),
    /** The blocks: a snapshot of the Yjs state below (search, export, versions), rewritten at each save. */
    content: jsonb('content').$type<DocumentBlock[]>().notNull(),
    /** The Yjs state the live editor works on. Null until someone opens the document: it is then built from `content`. */
    ydoc: bytea('ydoc'),
    /** +1 at each save of the live editor: it tells a page that the document moved on. */
    revision: integer('revision').notNull().default(1),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: text('updated_by').references(() => user.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('document_project_id_idx').on(table.projectId),
    // A project has one cahier des charges.
    uniqueIndex('document_spec_idx')
      .on(table.projectId)
      .where(sql`${table.kind} = 'spec'`),
  ],
)

/**
 * A project file that goes with a document: a call for tenders, the client's own cahier
 * des charges, annexes. It stays a file of the project, with its versions.
 */
export const documentFile = pgTable(
  'document_file',
  {
    ...owners,
    documentId: uuid('document_id')
      .notNull()
      .references(() => document.id, { onDelete: 'cascade' }),
    fileId: uuid('file_id')
      .notNull()
      .references(() => projectFile.id, { onDelete: 'cascade' }),
    addedBy: text('added_by').references(() => user.id, { onDelete: 'set null' }),
    addedAt: timestamp('added_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.documentId, table.fileId] }),
    index('document_file_file_id_idx').on(table.fileId),
  ],
)

/**
 * A validation of a document (ADR 0008, decision 12): the photograph taken when it was
 * asked for. Approved, it is version `number`, never changed. Decisions: `validation`.
 */
export const documentVersion = pgTable(
  'document_version',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...owners,
    documentId: uuid('document_id')
      .notNull()
      .references(() => document.id, { onDelete: 'cascade' }),
    /** 1, 2…: given on approval, null until then and for what was refused or withdrawn. */
    number: integer('number'),
    status: text('status').$type<VersionStatus>().notNull().default('pending'),
    /** Frozen by the approval of the project's launch, not by a request of its own. */
    fromLaunch: boolean('from_launch').notNull().default(false),
    content: jsonb('content').$type<DocumentBlock[]>().notNull(),
    message: text('message'),
    requestedBy: text('requested_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
  },
  (table) => [
    index('document_version_document_id_idx').on(table.documentId, table.createdAt),
    uniqueIndex('document_version_number_idx').on(table.documentId, table.number),
    uniqueIndex('document_version_one_pending_idx')
      .on(table.documentId)
      .where(sql`${table.status} = 'pending'`),
  ],
)

/**
 * The documents of reference as a version saw them: which version of which file. While the
 * version waits or stands, the file cannot be erased from the trash.
 */
export const documentVersionFile = pgTable(
  'document_version_file',
  {
    ...owners,
    versionId: uuid('version_id')
      .notNull()
      .references(() => documentVersion.id, { onDelete: 'cascade' }),
    fileId: uuid('file_id').references(() => projectFile.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    fileVersion: integer('file_version').notNull(),
    size: bigint('size', { mode: 'number' }).notNull(),
    contentType: text('content_type').notNull(),
  },
  (table) => [
    index('document_version_file_version_id_idx').on(table.versionId),
    index('document_version_file_file_id_idx').on(table.fileId),
  ],
)

/**
 * A conversation on the cahier des charges (ADR 0008, decision 14), about a passage or the
 * whole document. The passage is two Yjs relative positions (they follow the text as it is
 * edited) and the words quoted when the thread began.
 */
export const documentThread = pgTable(
  'document_thread',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...owners,
    documentId: uuid('document_id')
      .notNull()
      .references(() => document.id, { onDelete: 'cascade' }),
    /** `{ from, to }` as Yjs relative positions; null for a comment on the whole document. */
    anchor: jsonb('anchor').$type<{ from: Record<string, unknown>; to: Record<string, unknown> }>(),
    quote: text('quote'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    /** Last reply or change: the order of threads that point nowhere. */
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    resolvedBy: text('resolved_by').references(() => user.id, { onDelete: 'set null' }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  },
  (table) => [index('document_thread_document_id_idx').on(table.documentId, table.createdAt)],
)

/** One message of a thread; the first is the comment itself. */
export const documentComment = pgTable(
  'document_comment',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...owners,
    threadId: uuid('thread_id')
      .notNull()
      .references(() => documentThread.id, { onDelete: 'cascade' }),
    authorId: text('author_id').references(() => user.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    /** The people the text names with `@`, found by the server. */
    mentions: jsonb('mentions').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    editedAt: timestamp('edited_at', { withTimezone: true }),
  },
  (table) => [index('document_comment_thread_id_idx').on(table.threadId, table.createdAt)],
)
