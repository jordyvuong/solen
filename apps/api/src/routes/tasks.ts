import {
  canBeMentioned,
  canEditTasks,
  canViewProject,
  CHECKLIST_LABEL_MAX,
  COMMENT_BODY_MAX,
  isProjectRole,
  isReadOnly,
  MAX_BLOCKERS,
  MAX_CHECKLIST_ITEMS,
  MAX_TASK_LABELS,
  TASK_DESCRIPTION_MAX,
  TASK_LABEL_MAX,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TASK_TITLE_MAX,
  taskKey,
  wouldCycle,
  isIsoDate,
} from '@repo/core'
import { schema, type Database } from '@repo/db'
import type { EmailJob } from '@repo/queue'
import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { Response, Router } from 'express'
import { z } from 'zod'
import type { Audited, Tx } from '../http/audited'
import { HttpError, parseBody } from '../http/errors'
import { loadProject, type Scope } from '../http/projects'
import { namedIn, tellMentioned } from '../http/mentions'
import { sessionOf } from '../http/session'
import { insertTasks, syncCriterion } from '../http/tasks'
import { UUID } from '../http/ids'

/** What the task routes share with the projects router. */
export interface TaskContext {
  db: Database
  scope: (res: Response) => Promise<Scope>
  audited: Audited
  notify: (s: Scope, projectId: string) => void
  enqueueEmail: (job: EmailJob) => Promise<void>
  appUrl: string
}

type Project = typeof schema.project.$inferSelect
type Task = typeof schema.task.$inferSelect

const labels = z
  .array(z.string().trim().min(1).max(TASK_LABEL_MAX))
  .max(MAX_TASK_LABELS)
  .transform((list) => [...new Set(list)])

const taskFields = z.object({
  title: z.string().trim().min(1).max(TASK_TITLE_MAX),
  description: z
    .string()
    .trim()
    .max(TASK_DESCRIPTION_MAX)
    .transform((value) => value || null)
    .nullable(),
  status: z.enum(TASK_STATUSES),
  priority: z.enum(TASK_PRIORITIES),
  assigneeId: z.string().min(1).nullable(),
  dueDate: z.string().refine(isIsoDate).nullable(),
  phaseId: z.string().regex(UUID).nullable(),
  labels,
  rank: z.number().finite(),
  criterionId: z.string().regex(UUID).nullable(),
})

/** Fields whose change is told in the task's activity. */
const TRACKED = [
  'status',
  'assigneeId',
  'phaseId',
  'dueDate',
  'priority',
  'title',
  'criterionId',
] as const
const EVENT_KIND: Record<(typeof TRACKED)[number], string> = {
  status: 'status',
  assigneeId: 'assignee',
  phaseId: 'phase',
  dueDate: 'due_date',
  priority: 'priority',
  title: 'title',
  criterionId: 'criterion',
}

/** Tasks of a project: board, detail, sub-tasks, dependencies, comments, activity. */
export function registerTaskRoutes(
  router: Router,
  { db, scope, audited, notify, enqueueEmail, appUrl }: TaskContext,
) {
  /** The project, if the caller sees it; `write` also needs a team member and an open project. */
  async function projectFor(res: Response, projectId: string, write: boolean) {
    const s = await scope(res)
    const { project, access } = await loadProject(db, s, projectId)
    if (write) {
      if (!canEditTasks(access)) throw new HttpError(403, 'forbidden')
      if (isReadOnly(project.status)) throw new HttpError(409, 'project_closed')
    }
    return { s, project, access }
  }

  async function loadTask(projectId: string, taskId: string, { deleted = false } = {}) {
    if (!UUID.test(taskId)) throw new HttpError(404, 'not_found')
    const [found] = await db
      .select()
      .from(schema.task)
      .where(
        and(
          eq(schema.task.id, taskId),
          eq(schema.task.projectId, projectId),
          deleted ? sql`${schema.task.deletedAt} is not null` : isNull(schema.task.deletedAt),
        ),
      )
      .limit(1)
    if (!found) throw new HttpError(404, 'not_found')
    return found
  }

  /** Checks the references a task points to: its assignee, phase and criterion. */
  async function checkReferences(
    project: Project,
    fields: {
      assigneeId?: string | null
      phaseId?: string | null
      criterionId?: string | null
      /** The task's phase once changed: its criterion must belong to it. */
      taskPhaseId?: string | null
    },
  ) {
    if (fields.assigneeId) {
      const [member] = await db
        .select({ userId: schema.projectMember.userId })
        .from(schema.projectMember)
        .where(
          and(
            eq(schema.projectMember.projectId, project.id),
            eq(schema.projectMember.userId, fields.assigneeId),
          ),
        )
        .limit(1)
      if (!member) throw new HttpError(400, 'assignee_not_in_project')
    }
    if (fields.phaseId) {
      const [phase] = await db
        .select({ id: schema.projectPhase.id })
        .from(schema.projectPhase)
        .where(
          and(
            eq(schema.projectPhase.id, fields.phaseId),
            eq(schema.projectPhase.projectId, project.id),
          ),
        )
        .limit(1)
      if (!phase) throw new HttpError(400, 'phase_not_in_project')
    }
    if (fields.criterionId) {
      const [criterion] = await db
        .select({ phaseId: schema.phaseCriterion.phaseId })
        .from(schema.phaseCriterion)
        .where(
          and(
            eq(schema.phaseCriterion.id, fields.criterionId),
            eq(schema.phaseCriterion.projectId, project.id),
          ),
        )
        .limit(1)
      // A task proves a criterion of its own phase.
      if (!criterion || criterion.phaseId !== (fields.taskPhaseId ?? null)) {
        throw new HttpError(400, 'criterion_not_in_phase')
      }
    }
  }

  async function event(tx: Tx, task: Task, actorId: string, kind: string, data = {}) {
    await tx.insert(schema.taskEvent).values({
      organizationId: task.organizationId,
      projectId: task.projectId,
      taskId: task.id,
      actorId,
      kind,
      data,
      // Not now(): several events of one change keep their order (now() is the transaction's time).
      createdAt: sql`clock_timestamp()`,
    })
  }

  /** The board: every task of the project with what its card shows. */
  router.get('/:projectId/tasks', async (req, res) => {
    const { project } = await projectFor(res, req.params.projectId, false)
    res.json({ tasks: await summaries(db, project) })
  })

  router.post('/:projectId/tasks', async (req, res) => {
    const body = parseBody(
      taskFields
        .partial()
        .required({ title: true })
        .extend({ description: taskFields.shape.description.optional() }),
      req.body,
    )
    const { s, project } = await projectFor(res, req.params.projectId, true)
    // In the phase in progress unless told otherwise (null: across phases).
    let phaseId = body.phaseId
    if (phaseId === undefined) {
      const [current] = await db
        .select({ id: schema.projectPhase.id })
        .from(schema.projectPhase)
        .where(
          and(
            eq(schema.projectPhase.projectId, project.id),
            inArray(schema.projectPhase.status, ['in_progress', 'in_review']),
          ),
        )
        .orderBy(asc(schema.projectPhase.position))
        .limit(1)
      phaseId = current?.id ?? null
    }
    await checkReferences(project, { ...body, phaseId, taskPhaseId: phaseId })
    const status = body.status ?? 'todo'
    // At the end of its column unless placed.
    const [{ last } = { last: null }] = await db
      .select({ last: sql<number | null>`max(${schema.task.rank})` })
      .from(schema.task)
      .where(and(eq(schema.task.projectId, project.id), eq(schema.task.status, status)))

    const created = await db.transaction(async (tx) => {
      const [row] = await insertTasks(tx, project, [
        {
          title: body.title,
          description: body.description ?? null,
          status,
          priority: body.priority ?? 'none',
          assigneeId: body.assigneeId ?? null,
          dueDate: body.dueDate ?? null,
          phaseId,
          labels: body.labels ?? [],
          rank: body.rank ?? (last ?? 0) + 1,
          criterionId: body.criterionId ?? null,
          createdBy: s.userId,
          completedAt: status === 'done' ? new Date() : null,
        },
      ])
      if (!row) throw new Error('task insert returned nothing')
      await event(tx, row, s.userId, 'created')
      await syncCriterion(tx, row.criterionId, s.userId)
      return row
    })
    notify(s, project.id)
    res.status(201).json({ ...created, key: taskKey(project.code, created.number) })
  })

  router.get('/:projectId/tasks/:taskId', async (req, res) => {
    const { project } = await projectFor(res, req.params.projectId, false)
    const task = await loadTask(project.id, req.params.taskId)
    res.json(await detail(db, project, task))
  })

  router.patch('/:projectId/tasks/:taskId', async (req, res) => {
    const body = parseBody(taskFields.partial(), req.body)
    const { s, project } = await projectFor(res, req.params.projectId, true)
    const task = await loadTask(project.id, req.params.taskId)
    const phaseId = body.phaseId === undefined ? task.phaseId : body.phaseId
    // Moving to another phase drops a criterion of the former one.
    let criterionId = body.criterionId === undefined ? task.criterionId : body.criterionId
    if (body.phaseId !== undefined && body.criterionId === undefined && phaseId !== task.phaseId) {
      criterionId = null
    }
    await checkReferences(project, {
      assigneeId: body.assigneeId,
      phaseId: body.phaseId,
      // Checked when it changes, or when the task changes phase.
      criterionId:
        criterionId !== task.criterionId || phaseId !== task.phaseId ? criterionId : null,
      taskPhaseId: phaseId,
    })
    const changes = {
      ...body,
      criterionId,
      ...(body.status &&
        body.status !== task.status && {
          completedAt: body.status === 'done' ? new Date() : null,
        }),
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(schema.task)
        .set(changes)
        .where(eq(schema.task.id, task.id))
        .returning()
      if (!row) throw new HttpError(404, 'not_found')
      for (const field of TRACKED) {
        const before = task[field]
        const after = row[field]
        if (field in changes && before !== after) {
          await event(tx, row, s.userId, EVENT_KIND[field], { from: before, to: after })
        }
      }
      // The criterion it proves (former and current) follows its status.
      await syncCriterion(tx, task.criterionId, s.userId)
      if (row.criterionId !== task.criterionId) await syncCriterion(tx, row.criterionId, s.userId)
      return row
    })
    notify(s, project.id)
    res.json({ ...updated, key: taskKey(project.code, updated.number) })
  })

  /** To the trash: hidden, restorable (toast, Corbeille) for TRASH_RETENTION_DAYS; journalised. */
  router.delete('/:projectId/tasks/:taskId', async (req, res) => {
    const { s, project } = await projectFor(res, req.params.projectId, true)
    const task = await loadTask(project.id, req.params.taskId)
    await audited(req, res, s, async (tx) => {
      await tx
        .update(schema.task)
        .set({ deletedAt: new Date(), deletedBy: s.userId })
        .where(eq(schema.task.id, task.id))
      await syncCriterion(tx, task.criterionId, s.userId)
      return {
        result: undefined,
        entry: {
          action: 'task.deleted',
          targetType: 'task',
          targetId: task.id,
          metadata: {
            projectId: project.id,
            key: taskKey(project.code, task.number),
            title: task.title,
          },
        },
      }
    })
    notify(s, project.id)
    res.status(204).end()
  })

  router.post('/:projectId/tasks/:taskId/restore', async (req, res) => {
    const { s, project } = await projectFor(res, req.params.projectId, true)
    const task = await loadTask(project.id, req.params.taskId, { deleted: true })
    await audited(req, res, s, async (tx) => {
      await tx
        .update(schema.task)
        .set({ deletedAt: null, deletedBy: null })
        .where(eq(schema.task.id, task.id))
      await syncCriterion(tx, task.criterionId, s.userId)
      return {
        result: undefined,
        entry: {
          action: 'task.restored',
          targetType: 'task',
          targetId: task.id,
          metadata: {
            projectId: project.id,
            key: taskKey(project.code, task.number),
            title: task.title,
          },
        },
      }
    })
    notify(s, project.id)
    res.status(204).end()
  })

  // Sub-tasks

  router.post('/:projectId/tasks/:taskId/checklist', async (req, res) => {
    const body = parseBody(
      z.object({ label: z.string().trim().min(1).max(CHECKLIST_LABEL_MAX) }),
      req.body,
    )
    const { s, project } = await projectFor(res, req.params.projectId, true)
    const task = await loadTask(project.id, req.params.taskId)
    const [{ total } = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(schema.taskChecklistItem)
      .where(eq(schema.taskChecklistItem.taskId, task.id))
    if (total >= MAX_CHECKLIST_ITEMS) throw new HttpError(409, 'too_many_items')
    const [item] = await db
      .insert(schema.taskChecklistItem)
      .values({
        organizationId: project.organizationId,
        projectId: project.id,
        taskId: task.id,
        position: total,
        label: body.label,
      })
      .returning()
    notify(s, project.id)
    res.status(201).json(item)
  })

  router.patch('/:projectId/tasks/:taskId/checklist/:itemId', async (req, res) => {
    const body = parseBody(
      z
        .object({ label: z.string().trim().min(1).max(CHECKLIST_LABEL_MAX), done: z.boolean() })
        .partial(),
      req.body,
    )
    const { s, project } = await projectFor(res, req.params.projectId, true)
    const task = await loadTask(project.id, req.params.taskId)
    if (!UUID.test(req.params.itemId)) throw new HttpError(404, 'not_found')
    const [item] = await db
      .update(schema.taskChecklistItem)
      .set({
        ...body,
        ...(body.done !== undefined && {
          doneBy: body.done ? s.userId : null,
          doneAt: body.done ? new Date() : null,
        }),
      })
      .where(
        and(
          eq(schema.taskChecklistItem.id, req.params.itemId),
          eq(schema.taskChecklistItem.taskId, task.id),
        ),
      )
      .returning()
    if (!item) throw new HttpError(404, 'not_found')
    notify(s, project.id)
    res.json(item)
  })

  router.delete('/:projectId/tasks/:taskId/checklist/:itemId', async (req, res) => {
    const { s, project } = await projectFor(res, req.params.projectId, true)
    const task = await loadTask(project.id, req.params.taskId)
    if (!UUID.test(req.params.itemId)) throw new HttpError(404, 'not_found')
    await db.transaction(async (tx) => {
      const [removed] = await tx
        .delete(schema.taskChecklistItem)
        .where(
          and(
            eq(schema.taskChecklistItem.id, req.params.itemId),
            eq(schema.taskChecklistItem.taskId, task.id),
          ),
        )
        .returning()
      if (!removed) throw new HttpError(404, 'not_found')
      await tx
        .update(schema.taskChecklistItem)
        .set({ position: sql`${schema.taskChecklistItem.position} - 1` })
        .where(
          and(
            eq(schema.taskChecklistItem.taskId, task.id),
            sql`${schema.taskChecklistItem.position} > ${removed.position}`,
          ),
        )
    })
    notify(s, project.id)
    res.status(204).end()
  })

  // Dependencies

  /** What the task waits on: tasks of the same project, never in a loop. */
  router.put('/:projectId/tasks/:taskId/blockers', async (req, res) => {
    const body = parseBody(
      z.object({ taskIds: z.array(z.string().regex(UUID)).max(MAX_BLOCKERS) }),
      req.body,
    )
    const { s, project } = await projectFor(res, req.params.projectId, true)
    const task = await loadTask(project.id, req.params.taskId)
    const wanted = [...new Set(body.taskIds)]
    if (wanted.length > 0) {
      const found = await db
        .select({ id: schema.task.id })
        .from(schema.task)
        .where(
          and(
            eq(schema.task.projectId, project.id),
            inArray(schema.task.id, wanted),
            isNull(schema.task.deletedAt),
          ),
        )
      if (found.length !== wanted.length) throw new HttpError(400, 'blocker_not_in_project')
    }
    const others = await db
      .select({
        taskId: schema.taskDependency.taskId,
        blockedById: schema.taskDependency.blockedById,
      })
      .from(schema.taskDependency)
      .where(
        and(
          eq(schema.taskDependency.projectId, project.id),
          ne(schema.taskDependency.taskId, task.id),
        ),
      )
    const edges = [...others]
    for (const blockerId of wanted) {
      if (wouldCycle(edges, task.id, blockerId)) throw new HttpError(400, 'dependency_cycle')
      edges.push({ taskId: task.id, blockedById: blockerId })
    }
    await db.transaction(async (tx) => {
      await tx.delete(schema.taskDependency).where(eq(schema.taskDependency.taskId, task.id))
      if (wanted.length > 0) {
        await tx.insert(schema.taskDependency).values(
          wanted.map((blockedById) => ({
            organizationId: project.organizationId,
            projectId: project.id,
            taskId: task.id,
            blockedById,
          })),
        )
      }
    })
    notify(s, project.id)
    res.json({ taskIds: wanted })
  })

  // Comments: whoever sees the project, guests included (they "commentent").

  /** Who a comment may name: the project's team (guests too, they follow their tasks). */
  async function mentionable(projectId: string) {
    const members = await db
      .select({
        id: schema.user.id,
        name: schema.user.name,
        email: schema.user.email,
        role: schema.projectMember.role,
      })
      .from(schema.projectMember)
      .innerJoin(schema.user, eq(schema.user.id, schema.projectMember.userId))
      .where(eq(schema.projectMember.projectId, projectId))
    return members.filter((member) => canBeMentioned(member.role, 'task'))
  }

  /** Writes to the people a comment names (`named`, found by `namedIn`). */
  function tell(params: {
    project: Project
    task: Task
    people: Awaited<ReturnType<typeof mentionable>>
    named: string[]
    authorName: string
    text: string
  }) {
    const key = taskKey(params.project.code, params.task.number)
    return tellMentioned({
      people: params.people,
      named: params.named,
      enqueueEmail,
      build: (person) => ({
        template: 'task-mention',
        to: person.email,
        data: {
          name: person.name,
          authorName: params.authorName,
          projectName: params.project.name,
          taskKey: key,
          taskTitle: params.task.title,
          comment: params.text,
          url: `${appUrl}/projets/${params.project.id}/taches?tache=${key}`,
        },
      }),
    })
  }

  router.post('/:projectId/tasks/:taskId/comments', async (req, res) => {
    const body = parseBody(
      z.object({ body: z.string().trim().min(1).max(COMMENT_BODY_MAX) }),
      req.body,
    )
    const { s, project } = await projectFor(res, req.params.projectId, false)
    if (isReadOnly(project.status)) throw new HttpError(409, 'project_closed')
    const task = await loadTask(project.id, req.params.taskId)
    const people = await mentionable(project.id)
    const mentions = namedIn(body.body, people, s.userId)
    const [comment] = await db
      .insert(schema.taskComment)
      .values({
        organizationId: project.organizationId,
        projectId: project.id,
        taskId: task.id,
        authorId: s.userId,
        body: body.body,
        mentions,
      })
      .returning()
    notify(s, project.id)
    await tell({
      project,
      task,
      people,
      named: mentions,
      authorName: sessionOf(res).user.name,
      text: body.body,
    })
    res.status(201).json(comment)
  })

  /** Its author edits or deletes a comment. */
  router.patch('/:projectId/tasks/:taskId/comments/:commentId', async (req, res) => {
    const body = parseBody(
      z.object({ body: z.string().trim().min(1).max(COMMENT_BODY_MAX) }),
      req.body,
    )
    const { s, project } = await projectFor(res, req.params.projectId, false)
    if (isReadOnly(project.status)) throw new HttpError(409, 'project_closed')
    const task = await loadTask(project.id, req.params.taskId)
    if (!UUID.test(req.params.commentId)) throw new HttpError(404, 'not_found')
    const mine = and(
      eq(schema.taskComment.id, req.params.commentId),
      eq(schema.taskComment.taskId, task.id),
      eq(schema.taskComment.authorId, s.userId),
    )
    const [[before], people] = await Promise.all([
      db.select({ mentions: schema.taskComment.mentions }).from(schema.taskComment).where(mine),
      mentionable(project.id),
    ])
    if (!before) throw new HttpError(404, 'not_found')
    const mentions = namedIn(body.body, people, s.userId)
    const [comment] = await db
      .update(schema.taskComment)
      .set({ body: body.body, mentions, editedAt: new Date() })
      .where(mine)
      .returning()
    if (!comment) throw new HttpError(404, 'not_found')
    notify(s, project.id)
    // Only the names the edit adds are written to: the others were, when it was first sent.
    const added = mentions.filter((id) => !before.mentions.includes(id))
    if (added.length > 0) {
      await tell({
        project,
        task,
        people,
        named: added,
        authorName: sessionOf(res).user.name,
        text: body.body,
      })
    }
    res.json(comment)
  })

  router.delete('/:projectId/tasks/:taskId/comments/:commentId', async (req, res) => {
    const { s, project } = await projectFor(res, req.params.projectId, false)
    if (isReadOnly(project.status)) throw new HttpError(409, 'project_closed')
    const task = await loadTask(project.id, req.params.taskId)
    if (!UUID.test(req.params.commentId)) throw new HttpError(404, 'not_found')
    const [removed] = await db
      .delete(schema.taskComment)
      .where(
        and(
          eq(schema.taskComment.id, req.params.commentId),
          eq(schema.taskComment.taskId, task.id),
          eq(schema.taskComment.authorId, s.userId),
        ),
      )
      .returning()
    if (!removed) throw new HttpError(404, 'not_found')
    notify(s, project.id)
    res.status(204).end()
  })
}

/** What a card carries of a description: enough for its two lines. */
const CARD_DESCRIPTION_MAX = 200

/** The cards of a project's board. */
async function summaries(db: Database, project: Project) {
  const tasks = await db
    .select()
    .from(schema.task)
    .where(and(eq(schema.task.projectId, project.id), isNull(schema.task.deletedAt)))
    .orderBy(asc(schema.task.rank), asc(schema.task.number))
  const [checklist, dependencies, comments] = await Promise.all([
    db
      .select({
        taskId: schema.taskChecklistItem.taskId,
        total: sql<number>`count(*)::int`,
        done: sql<number>`count(*) filter (where ${schema.taskChecklistItem.done})::int`,
      })
      .from(schema.taskChecklistItem)
      .where(eq(schema.taskChecklistItem.projectId, project.id))
      .groupBy(schema.taskChecklistItem.taskId),
    db
      .select({
        taskId: schema.taskDependency.taskId,
        blockedById: schema.taskDependency.blockedById,
      })
      .from(schema.taskDependency)
      .where(eq(schema.taskDependency.projectId, project.id)),
    db
      .select({ taskId: schema.taskComment.taskId, total: sql<number>`count(*)::int` })
      .from(schema.taskComment)
      .where(eq(schema.taskComment.projectId, project.id))
      .groupBy(schema.taskComment.taskId),
  ])
  const open = new Set(tasks.filter((t) => t.status !== 'done').map((t) => t.id))
  return tasks.map((task) => {
    const counts = checklist.find((c) => c.taskId === task.id)
    return {
      id: task.id,
      key: taskKey(project.code, task.number),
      number: task.number,
      title: task.title,
      /** Its start: the card shows two lines. */
      description: task.description ? task.description.slice(0, CARD_DESCRIPTION_MAX) : null,
      status: task.status,
      priority: task.priority,
      assigneeId: task.assigneeId,
      dueDate: task.dueDate,
      phaseId: task.phaseId,
      labels: task.labels,
      rank: task.rank,
      criterionId: task.criterionId,
      sourceGateId: task.sourceGateId,
      completedAt: task.completedAt,
      createdAt: task.createdAt,
      checklist: { total: counts?.total ?? 0, done: counts?.done ?? 0 },
      comments: comments.find((c) => c.taskId === task.id)?.total ?? 0,
      blockedBy: dependencies.filter((d) => d.taskId === task.id).map((d) => d.blockedById),
      /** Waits on a task still open. */
      blocked: dependencies.some((d) => d.taskId === task.id && open.has(d.blockedById)),
    }
  })
}

/** A task with its sub-tasks, dependencies, comments and activity (the detail panel). */
async function detail(db: Database, project: Project, task: Task) {
  const [checklist, blockedBy, blocking, comments, events] = await Promise.all([
    db
      .select()
      .from(schema.taskChecklistItem)
      .where(eq(schema.taskChecklistItem.taskId, task.id))
      .orderBy(asc(schema.taskChecklistItem.position)),
    db
      .select({
        id: schema.task.id,
        number: schema.task.number,
        title: schema.task.title,
        status: schema.task.status,
      })
      .from(schema.taskDependency)
      .innerJoin(schema.task, eq(schema.task.id, schema.taskDependency.blockedById))
      .where(and(eq(schema.taskDependency.taskId, task.id), isNull(schema.task.deletedAt))),
    db
      .select({
        id: schema.task.id,
        number: schema.task.number,
        title: schema.task.title,
        status: schema.task.status,
      })
      .from(schema.taskDependency)
      .innerJoin(schema.task, eq(schema.task.id, schema.taskDependency.taskId))
      .where(and(eq(schema.taskDependency.blockedById, task.id), isNull(schema.task.deletedAt))),
    db
      .select({
        id: schema.taskComment.id,
        authorId: schema.taskComment.authorId,
        authorName: schema.user.name,
        authorImage: schema.user.image,
        body: schema.taskComment.body,
        mentions: schema.taskComment.mentions,
        createdAt: schema.taskComment.createdAt,
        editedAt: schema.taskComment.editedAt,
      })
      .from(schema.taskComment)
      .leftJoin(schema.user, eq(schema.user.id, schema.taskComment.authorId))
      .where(eq(schema.taskComment.taskId, task.id))
      .orderBy(asc(schema.taskComment.createdAt)),
    db
      .select({
        id: schema.taskEvent.id,
        actorId: schema.taskEvent.actorId,
        actorName: schema.user.name,
        kind: schema.taskEvent.kind,
        data: schema.taskEvent.data,
        createdAt: schema.taskEvent.createdAt,
      })
      .from(schema.taskEvent)
      .leftJoin(schema.user, eq(schema.user.id, schema.taskEvent.actorId))
      .where(eq(schema.taskEvent.taskId, task.id))
      .orderBy(desc(schema.taskEvent.createdAt))
      .limit(100),
  ])
  // The names behind the `@`s, to show them as names.
  const mentioned = [...new Set(comments.flatMap((comment) => comment.mentions))]
  const names = new Map(
    mentioned.length === 0
      ? []
      : (
          await db
            .select({ id: schema.user.id, name: schema.user.name })
            .from(schema.user)
            .where(inArray(schema.user.id, mentioned))
        ).map((person) => [person.id, person.name] as const),
  )
  const keyed = (t: { id: string; number: number; title: string; status: string }) => ({
    ...t,
    key: taskKey(project.code, t.number),
  })
  return {
    ...task,
    key: taskKey(project.code, task.number),
    checklist,
    blockedBy: blockedBy.map(keyed),
    blocking: blocking.map(keyed),
    comments: comments.map(({ mentions, ...comment }) => ({
      ...comment,
      mentions: mentions.flatMap((id) => names.get(id) ?? []),
    })),
    events: events.reverse(),
  }
}

/** How many of the caller's tasks were finished since Monday ("Tâches terminées", home). */
export async function doneThisWeek(db: Database, s: Scope) {
  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(schema.task)
    .innerJoin(schema.project, eq(schema.project.id, schema.task.projectId))
    .where(
      and(
        eq(schema.task.organizationId, s.organizationId),
        eq(schema.task.assigneeId, s.userId),
        isNull(schema.task.deletedAt),
        isNull(schema.project.deletedAt),
        eq(schema.task.status, 'done'),
        sql`${schema.task.completedAt} >= date_trunc('week', now())`,
      ),
    )
  return row?.total ?? 0
}

/** The dependencies between unfinished tasks that touch these ones, with who holds each side. */
async function openDependencies(db: Database, s: Scope, ids: string[]) {
  if (ids.length === 0) return []
  const blocked = alias(schema.task, 'blocked')
  const blocker = alias(schema.task, 'blocker')
  const blockedUser = alias(schema.user, 'blocked_user')
  const blockerUser = alias(schema.user, 'blocker_user')
  const { taskDependency } = schema
  return db
    .select({
      taskId: taskDependency.taskId,
      blockedById: taskDependency.blockedById,
      blockedUser: blocked.assigneeId,
      blockedName: blockedUser.name,
      blockerId: blocker.assigneeId,
      blockerName: blockerUser.name,
      blockerNumber: blocker.number,
      blockerTitle: blocker.title,
    })
    .from(taskDependency)
    .innerJoin(blocked, eq(blocked.id, taskDependency.taskId))
    .innerJoin(blocker, eq(blocker.id, taskDependency.blockedById))
    .leftJoin(blockedUser, eq(blockedUser.id, blocked.assigneeId))
    .leftJoin(blockerUser, eq(blockerUser.id, blocker.assigneeId))
    .where(
      and(
        eq(taskDependency.organizationId, s.organizationId),
        or(inArray(taskDependency.taskId, ids), inArray(taskDependency.blockedById, ids)),
        isNull(blocked.deletedAt),
        isNull(blocker.deletedAt),
        ne(blocked.status, 'done'),
        ne(blocker.status, 'done'),
      ),
    )
    .orderBy(asc(blocker.number), asc(blocked.number))
}

/**
 * The caller's open tasks across the projects they see ("Mes tâches", "Ce qui
 * m'attend"), the soonest due first.
 */
export async function assignedTasks(db: Database, s: Scope) {
  const rows = await db
    .select({
      id: schema.task.id,
      number: schema.task.number,
      title: schema.task.title,
      status: schema.task.status,
      priority: schema.task.priority,
      dueDate: schema.task.dueDate,
      phaseId: schema.task.phaseId,
      projectId: schema.project.id,
      projectName: schema.project.name,
      projectCode: schema.project.code,
      projectIcon: schema.project.icon,
      projectRole: schema.projectMember.role,
      projectStatus: schema.project.status,
    })
    .from(schema.task)
    .innerJoin(schema.project, eq(schema.project.id, schema.task.projectId))
    .leftJoin(
      schema.projectMember,
      and(
        eq(schema.projectMember.projectId, schema.project.id),
        eq(schema.projectMember.userId, s.userId),
      ),
    )
    .where(
      and(
        eq(schema.task.organizationId, s.organizationId),
        eq(schema.task.assigneeId, s.userId),
        isNull(schema.task.deletedAt),
        isNull(schema.project.deletedAt),
        ne(schema.task.status, 'done'),
      ),
    )
    .orderBy(sql`${schema.task.dueDate} asc nulls last`, asc(schema.task.number))
  const mine = rows.flatMap(({ projectRole, projectStatus, ...row }) => {
    const access = {
      orgRole: s.orgRole,
      projectRole: isProjectRole(projectRole) ? projectRole : null,
    }
    if (!canViewProject(access)) return []
    const canEdit = canEditTasks(access) && !isReadOnly(projectStatus)
    return [{ ...row, key: taskKey(row.projectCode, row.number), canEdit }]
  })
  const links = await openDependencies(
    db,
    s,
    mine.map((task) => task.id),
  )
  return mine.map((task) => ({
    ...task,
    /** The unfinished tasks this one waits on. */
    waitsOn: links
      .filter((link) => link.taskId === task.id)
      .map((link) => ({
        key: taskKey(task.projectCode, link.blockerNumber),
        title: link.blockerTitle,
        assignee: link.blockerId === s.userId ? null : link.blockerName,
      })),
    /** The others whose unfinished tasks wait on this one. */
    awaitedBy: [
      ...new Set(
        links.flatMap((link) =>
          link.blockedById === task.id && link.blockedName && link.blockedUser !== s.userId
            ? [link.blockedName]
            : [],
        ),
      ),
    ],
  }))
}
