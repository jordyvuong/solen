import { desc, eq, lt } from 'drizzle-orm'
import type { Database } from './index'
import { backupRun, member, user } from './schema/index'

/** Runs older than this are forgotten. */
const KEPT_DAYS = 90
/** What the script said, cut to what helps. */
const ERROR_MAX = 2000

export async function recordBackupRun(
  db: Database,
  run: { startedAt: Date; succeeded: boolean; sizeBytes?: number; error?: string },
) {
  await db.insert(backupRun).values({
    ...run,
    error: run.error?.trim().slice(-ERROR_MAX) || null,
  })
  await db
    .delete(backupRun)
    .where(lt(backupRun.finishedAt, new Date(Date.now() - KEPT_DAYS * 86_400_000)))
}

/** The runs kept, newest first. */
export function recentBackupRuns(db: Database) {
  return db.select().from(backupRun).orderBy(desc(backupRun.finishedAt)).limit(100)
}

/** The last run, and the last one that succeeded. */
export async function backupState(db: Database) {
  const last = (succeeded?: boolean) =>
    db
      .select()
      .from(backupRun)
      .where(succeeded === undefined ? undefined : eq(backupRun.succeeded, succeeded))
      .orderBy(desc(backupRun.finishedAt))
      .limit(1)
      .then((rows) => rows[0] ?? null)
  const [lastRun, lastSuccess] = await Promise.all([last(), last(true)])
  return { lastRun, lastSuccess }
}

/** Who is warned: the administrators of the installation's organizations, once each. */
export function backupAlertRecipients(db: Database) {
  return db
    .selectDistinct({ name: user.name, email: user.email })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(eq(member.role, 'admin'))
}
