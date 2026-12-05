import type { DocumentBlock, DocumentKind } from '@repo/core'
import { sql } from 'drizzle-orm'
import {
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
