import { criterionFromTasks, type TaskStatus } from '@repo/core'
import { schema } from '@repo/db'
import { and, eq, isNull, sql } from 'drizzle-orm'
import type { Tx } from './audited'
import { HttpError } from './errors'

type NewTask = Omit<
  typeof schema.task.$inferInsert,
  'id' | 'number' | 'organizationId' | 'projectId'
>

/**
 * Creates tasks with the project's next numbers (RSW-13, RSW-14…). The counter
 * moves in the same transaction: two creations never share a number.
 */
export async function insertTasks(
  tx: Tx,
  project: { id: string; organizationId: string },
  tasks: NewTask[],
) {
  if (tasks.length === 0) return []
  const [counter] = await tx
    .update(schema.project)
    .set({ taskCounter: sql`${schema.project.taskCounter} + ${tasks.length}` })
    .where(eq(schema.project.id, project.id))
    .returning({ last: schema.project.taskCounter })
  if (!counter) throw new HttpError(404, 'not_found')
  const first = counter.last - tasks.length + 1
  return tx
    .insert(schema.task)
    .values(
      tasks.map((task, index) => ({
        ...task,
        organizationId: project.organizationId,
        projectId: project.id,
        number: first + index,
      })),
    )
    .returning()
}

/**
 * A criterion linked to tasks follows them (ADR 0005): checked once they are
 * all done, unchecked if one reopens — only if it was checked this way, and
 * never once its phase is done.
 */
export async function syncCriterion(tx: Tx, criterionId: string | null, actorId: string) {
  if (!criterionId) return
  const [criterion] = await tx
    .select({
      status: schema.phaseCriterion.status,
      checkedByTasks: schema.phaseCriterion.checkedByTasks,
      phaseStatus: schema.projectPhase.status,
    })
    .from(schema.phaseCriterion)
    .innerJoin(schema.projectPhase, eq(schema.projectPhase.id, schema.phaseCriterion.phaseId))
    .where(eq(schema.phaseCriterion.id, criterionId))
    .limit(1)
  if (!criterion || criterion.phaseStatus === 'done') return

  const tasks = await tx
    .select({ status: schema.task.status })
    .from(schema.task)
    .where(and(eq(schema.task.criterionId, criterionId), isNull(schema.task.deletedAt)))
  const wanted = criterionFromTasks(tasks.map((t) => t.status as TaskStatus))

  if (wanted === 'checked' && criterion.status === 'unchecked') {
    await tx
      .update(schema.phaseCriterion)
      .set({
        status: 'checked',
        checkedByTasks: true,
        waivedReason: null,
        resolvedBy: actorId,
        resolvedAt: new Date(),
      })
      .where(eq(schema.phaseCriterion.id, criterionId))
  } else if (wanted === 'unchecked' && criterion.status === 'checked' && criterion.checkedByTasks) {
    await tx
      .update(schema.phaseCriterion)
      .set({ status: 'unchecked', checkedByTasks: false, resolvedBy: null, resolvedAt: null })
      .where(eq(schema.phaseCriterion.id, criterionId))
  }
}
