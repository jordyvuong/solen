import { isReadOnly } from '@repo/core'
import { schema, type Database } from '@repo/db'
import { and, asc, eq, gte, inArray, isNull } from 'drizzle-orm'
import type { Response, Router } from 'express'
import type { Scope } from '../http/projects'

/** How far back the home page compares what the caller finished. */
const COMPLETED_DAYS = 15

/**
 * What the home page needs beyond the caller's tasks and decisions: the phases of
 * the open projects they belong to, and when they finished their recent tasks.
 * Days are told by the browser, which knows the reader's time zone.
 */
export function registerHome(
  router: Router,
  { db, scope }: { db: Database; scope: (res: Response) => Promise<Scope> },
) {
  router.get('/home', async (_req, res) => {
    const s = await scope(res)
    const rows = await db
      .select({
        id: schema.project.id,
        name: schema.project.name,
        code: schema.project.code,
        icon: schema.project.icon,
        cover: schema.project.cover,
        status: schema.project.status,
        endDate: schema.project.endDate,
      })
      .from(schema.project)
      .innerJoin(
        schema.projectMember,
        and(
          eq(schema.projectMember.projectId, schema.project.id),
          eq(schema.projectMember.userId, s.userId),
        ),
      )
      .where(
        and(eq(schema.project.organizationId, s.organizationId), isNull(schema.project.deletedAt)),
      )
      .orderBy(asc(schema.project.name))
    const projects = rows.filter((project) => !isReadOnly(project.status))
    const ids = projects.map((project) => project.id)

    const since = new Date(Date.now() - COMPLETED_DAYS * 86_400_000)
    const [phases, completed] = await Promise.all([
      ids.length
        ? db
            .select({
              id: schema.projectPhase.id,
              projectId: schema.projectPhase.projectId,
              name: schema.projectPhase.name,
              status: schema.projectPhase.status,
              endDate: schema.projectPhase.endDate,
            })
            .from(schema.projectPhase)
            .where(inArray(schema.projectPhase.projectId, ids))
            .orderBy(asc(schema.projectPhase.position))
        : [],
      ids.length
        ? db
            .select({ at: schema.task.completedAt })
            .from(schema.task)
            .where(
              and(
                eq(schema.task.organizationId, s.organizationId),
                inArray(schema.task.projectId, ids),
                eq(schema.task.assigneeId, s.userId),
                eq(schema.task.status, 'done'),
                isNull(schema.task.deletedAt),
                gte(schema.task.completedAt, since),
              ),
            )
        : [],
    ])

    res.json({
      projects: projects.map(({ status: _, ...project }) => ({
        ...project,
        phases: phases
          .filter((phase) => phase.projectId === project.id)
          .map(({ projectId: __, ...phase }) => phase),
      })),
      completed: completed.map((task) => task.at),
    })
  })
}
