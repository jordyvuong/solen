import { isReadOnly } from '@repo/core'
import { schema, type Database } from '@repo/db'
import { and, asc, eq, gte, inArray, isNull, ne, or } from 'drizzle-orm'
import type { Response, Router } from 'express'
import type { Scope } from '../http/projects'

/** How far back the home page compares what the caller finished. */
const COMPLETED_DAYS = 15

/**
 * For a project manager: every task still open in the projects they manage, those
 * finished lately, and who can be given one.
 */
async function managedWork(
  db: Database,
  s: Scope,
  projects: { id: string; code: string; name: string }[],
  since: Date,
) {
  const ids = projects.map((project) => project.id)
  if (ids.length === 0) return { tasks: [], members: [] }
  const [tasks, members] = await Promise.all([
    db
      .select({
        id: schema.task.id,
        number: schema.task.number,
        title: schema.task.title,
        status: schema.task.status,
        dueDate: schema.task.dueDate,
        assigneeId: schema.task.assigneeId,
        completedAt: schema.task.completedAt,
        projectId: schema.task.projectId,
      })
      .from(schema.task)
      .where(
        and(
          eq(schema.task.organizationId, s.organizationId),
          inArray(schema.task.projectId, ids),
          isNull(schema.task.deletedAt),
          or(ne(schema.task.status, 'done'), gte(schema.task.completedAt, since)),
        ),
      )
      .orderBy(asc(schema.task.dueDate), asc(schema.task.number)),
    db
      .select({
        projectId: schema.projectMember.projectId,
        userId: schema.user.id,
        name: schema.user.name,
        image: schema.user.image,
        role: schema.projectMember.role,
      })
      .from(schema.projectMember)
      .innerJoin(schema.user, eq(schema.user.id, schema.projectMember.userId))
      .where(inArray(schema.projectMember.projectId, ids))
      .orderBy(asc(schema.user.name)),
  ])
  const byId = new Map(projects.map((project) => [project.id, project]))
  return {
    tasks: tasks.map(({ number, ...task }) => ({
      ...task,
      key: `${byId.get(task.projectId)!.code}-${number}`,
      projectName: byId.get(task.projectId)!.name,
    })),
    members,
  }
}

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
        role: schema.projectMember.role,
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
    const managed = projects.filter((project) => project.role === 'project_manager')
    const [team, phases, completed] = await Promise.all([
      managedWork(db, s, managed, since),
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
      projects: projects.map(({ status: _, role, ...project }) => ({
        ...project,
        managed: role === 'project_manager',
        phases: phases
          .filter((phase) => phase.projectId === project.id)
          .map(({ projectId: __, ...phase }) => phase),
      })),
      completed: completed.map((task) => task.at),
      team,
    })
  })
}
