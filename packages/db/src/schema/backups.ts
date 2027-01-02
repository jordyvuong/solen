import { bigint, boolean, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'

/**
 * Each run of the scheduled backup (ADR 0012). It is of the whole installation, not
 * of one organization, so it has no `organization_id`.
 */
export const backupRun = pgTable(
  'backup_run',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }).defaultNow().notNull(),
    succeeded: boolean('succeeded').notNull(),
    /** Size of the archive sent. */
    sizeBytes: bigint('size_bytes', { mode: 'number' }),
    /** The last lines the script said before it stopped. */
    error: text('error'),
  },
  (table) => [index('backup_run_finished_at_idx').on(table.finishedAt)],
)
