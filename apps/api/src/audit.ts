import type { AuditAction } from '@repo/core'
import { schema, type Database } from '@repo/db'

export interface AuditEntry {
  action: AuditAction
  organizationId?: string | null
  actorId?: string | null
  actorEmail?: string | null
  targetType?: string
  targetId?: string
  metadata?: Record<string, unknown>
  ipAddress?: string | null
  userAgent?: string | null
}

/** The database, or a transaction to write the entry with the change it records. */
export type AuditExecutor = Pick<Database, 'insert'>

export type AuditLogger = (entry: AuditEntry, executor?: AuditExecutor) => Promise<void>

/**
 * Writes to the audit log (append-only). For a business action, pass the action's
 * transaction: if the entry cannot be written, the action is rolled back (ADR 0002).
 */
export function createAuditLogger(db: Database): AuditLogger {
  return async (entry, executor = db) => {
    await executor.insert(schema.auditLog).values({
      ...entry,
      actorEmail: entry.actorEmail?.toLowerCase() ?? null,
      metadata: entry.metadata ?? {},
    })
  }
}

/**
 * For authentication events: a journal outage must not lock everyone out, so the
 * failure is reported to the logs and the sign-in goes on.
 */
export function bestEffort(audit: AuditLogger): AuditLogger {
  return async (entry, executor) => {
    try {
      await audit(entry, executor)
    } catch (error) {
      console.error('audit log write failed', entry.action, error)
    }
  }
}
