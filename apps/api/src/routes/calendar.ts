import {
  canEditDocuments,
  canEditTasks,
  canReadDocuments,
  canSeeAllProjects,
  isProjectRole,
  isReadOnly,
  taskKey,
} from '@repo/core'
import { schema, type Database } from '@repo/db'
import { and, asc, eq, inArray, isNotNull, isNull } from 'drizzle-orm'
import type { Response, Router } from 'express'
import type { Scope } from '../http/projects'

/**
 * The calendar across projects (page Calendrier): every task with a due date, every
 * meeting and every phase end of the projects the caller sees. The page narrows it
 * to what is theirs; what a role does not see is not sent.
 */
export function registerCalendar(
  router: Router,
  { db, scope }: { db: Database; scope: (res: Response) => Promise<Scope> },
) {
  router.get('/calendar', async (_req, res) => {
    const s = await scope(res)
    const mine = and(
      eq(schema.projectMember.projectId, schema.project.id),
      eq(schema.projectMember.userId, s.userId),
    )
    const query = db
      .select({
        id: schema.project.id,
        name: schema.project.name,
        code: schema.project.code,
        icon: schema.project.icon,
        status: schema.project.status,
        endDate: schema.project.endDate,
        role: schema.projectMember.role,
      })
      .from(schema.project)
    const rows = await (
      canSeeAllProjects(s.orgRole)
        ? query.leftJoin(schema.projectMember, mine)
        : query.innerJoin(schema.projectMember, mine)
    )
      .where(
        and(eq(schema.project.organizationId, s.organizationId), isNull(schema.project.deletedAt)),
      )
      .orderBy(asc(schema.project.name))

    const projects = rows.map(({ role, ...project }) => {
      const projectRole = isProjectRole(role) ? role : null
      const access = { orgRole: s.orgRole, projectRole }
      const open = !isReadOnly(project.status)
      return {
        ...project,
        member: projectRole !== null,
        canEditTasks: open && canEditTasks(access),
        canEditMeetings: open && canEditDocuments(access),
        seesMeetings: canReadDocuments(access),
      }
    })
    const ids = projects.map((project) => project.id)
    const withMeetings = projects.filter((p) => p.seesMeetings).map((p) => p.id)
    const codes = new Map(projects.map((project) => [project.id, project.code]))

    const [tasks, phases, meetings] = await Promise.all([
      ids.length
        ? db
            .select({
              id: schema.task.id,
              number: schema.task.number,
              title: schema.task.title,
              status: schema.task.status,
              dueDate: schema.task.dueDate,
              assigneeId: schema.task.assigneeId,
              projectId: schema.task.projectId,
            })
            .from(schema.task)
            .where(
              and(
                inArray(schema.task.projectId, ids),
                isNull(schema.task.deletedAt),
                isNotNull(schema.task.dueDate),
              ),
            )
            .orderBy(asc(schema.task.dueDate), asc(schema.task.number))
        : [],
      ids.length
        ? db
            .select({
              id: schema.projectPhase.id,
              projectId: schema.projectPhase.projectId,
              name: schema.projectPhase.name,
              position: schema.projectPhase.position,
              endDate: schema.projectPhase.endDate,
            })
            .from(schema.projectPhase)
            .where(
              and(
                inArray(schema.projectPhase.projectId, ids),
                isNotNull(schema.projectPhase.endDate),
              ),
            )
        : [],
      withMeetings.length
        ? db
            .select({
              id: schema.meeting.id,
              projectId: schema.meeting.projectId,
              title: schema.meeting.title,
              startsAt: schema.meeting.startsAt,
              endsAt: schema.meeting.endsAt,
              status: schema.meeting.status,
              attendee: schema.meetingAttendee.userId,
            })
            .from(schema.meeting)
            .leftJoin(
              schema.meetingAttendee,
              and(
                eq(schema.meetingAttendee.meetingId, schema.meeting.id),
                eq(schema.meetingAttendee.userId, s.userId),
              ),
            )
            .where(
              and(
                inArray(schema.meeting.projectId, withMeetings),
                isNull(schema.meeting.deletedAt),
              ),
            )
            .orderBy(asc(schema.meeting.startsAt))
        : [],
    ])

    res.json({
      projects: projects.map(({ seesMeetings: _, code: __, status: ___, ...project }) => project),
      tasks: tasks.map(({ number, ...task }) => ({
        ...task,
        key: taskKey(codes.get(task.projectId) ?? '', number),
      })),
      phases,
      meetings: meetings.map(({ attendee, ...meeting }) => ({
        ...meeting,
        attending: attendee !== null,
      })),
    })
  })
}
