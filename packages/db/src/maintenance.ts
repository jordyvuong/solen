import { TRASH_RETENTION_DAYS } from '@repo/core'
import { and, inArray, isNotNull, lte } from 'drizzle-orm'
import type { Database } from './index'
import * as schema from './schema/index'

/**
 * Deletes for good the projects left in the trash longer than TRASH_RETENTION_DAYS,
 * with their phases and team (cascade). Each one leaves an audit entry, written
 * in the same transaction: no deletion without its trace. Run every night by the
 * worker. Returns how many projects were deleted.
 */
export async function purgeTrashedProjects(db: Database, now: Date = new Date()) {
  const limit = new Date(now.getTime() - TRASH_RETENTION_DAYS * 86_400_000)
  return db.transaction(async (tx) => {
    const due = await tx
      .select({
        id: schema.project.id,
        organizationId: schema.project.organizationId,
        name: schema.project.name,
        code: schema.project.code,
        deletedAt: schema.project.deletedAt,
        deletedBy: schema.project.deletedBy,
      })
      .from(schema.project)
      .where(and(isNotNull(schema.project.deletedAt), lte(schema.project.deletedAt, limit)))
      .for('update')
    if (due.length === 0) return 0

    await tx.insert(schema.auditLog).values(
      due.map((project) => ({
        action: 'project.purged' as const,
        organizationId: project.organizationId,
        // The system, not a person: the retention period ran out.
        actorId: null,
        targetType: 'project',
        targetId: project.id,
        metadata: {
          name: project.name,
          code: project.code,
          deletedAt: project.deletedAt?.toISOString(),
          deletedBy: project.deletedBy,
        },
      })),
    )
    await tx.delete(schema.project).where(
      inArray(
        schema.project.id,
        due.map((project) => project.id),
      ),
    )
    return due.length
  })
}
