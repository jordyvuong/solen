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

export type AuditLogger = (entry: AuditEntry) => Promise<void>

/** Writes to the audit log (append-only). */
export function createAuditLogger(db: Database): AuditLogger {
  return async (entry) => {
    await db.insert(schema.auditLog).values({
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
  return async (entry) => {
    try {
      await audit(entry)
    } catch (error) {
      console.error('audit log write failed', entry.action, error)
    }
  }
}
