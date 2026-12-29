import {
  ACTION_MAX,
  AGENDA_ITEM_MAX,
  ATTENDEE_STATUSES,
  canEditMeeting,
  canEditProject,
  canEditTasks,
  canMoveMeeting,
  canReadDocuments,
  DECISION_MAX,
  isIsoDate,
  isReadOnly,
  MAX_MEETING_ITEMS,
  meetingEnd,
  MEETING_CADENCES,
  MEETING_LOCATION_MAX,
  MEETING_STATUSES,
  MEETING_TITLE_MAX,
  minutesTemplate,
  taskKey,
} from '@repo/core'
import { schema } from '@repo/db'
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm'
import type { Response, Router } from 'express'
import { z } from 'zod'
import type { Tx } from '../http/audited'
import { HttpError, parseBody } from '../http/errors'
import { loadProject } from '../http/projects'
import { sessionOf } from '../http/session'
import { insertTasks } from '../http/tasks'
import { markMinutesNotQueued, minutesSlack, recordMinutesRequest } from '../slack/minutes'
import { createSlackApi } from '../slack/stored'
import type { DocumentContext } from './documents'
import { UUID } from '../http/ids'

type LinkedTask = {
  id: string
  number: number
  title: string
  status: string
  assigneeId: string | null
  dueDate: string | null
  deletedAt: Date | null
}

/** Out of the trash: what every read of a meeting keeps to. */
const kept = isNull(schema.meeting.deletedAt)

const when = z
  .string()
  .datetime({ offset: true })
  .transform((value) => new Date(value))
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || null)
    .nullable()

const meetingFields = z.object({
  title: z.string().trim().min(1).max(MEETING_TITLE_MAX),
  startsAt: when,
  endsAt: when.nullable(),
  location: optionalText(MEETING_LOCATION_MAX),
})

const attendees = z
  .array(z.object({ userId: z.string().min(1), status: z.enum(ATTENDEE_STATUSES) }))
  .max(MAX_MEETING_ITEMS)

const agendaFields = z.object({
  title: z.string().trim().min(1).max(AGENDA_ITEM_MAX),
  presenterId: z.string().min(1).nullable(),
  done: z.boolean(),
})
const decisionFields = z.object({ body: z.string().trim().min(1).max(DECISION_MAX) })
const actionFields = z.object({
  body: z.string().trim().min(1).max(ACTION_MAX),
  assigneeId: z.string().min(1).nullable(),
  dueDate: z.string().refine(isIsoDate).nullable(),
  done: z.boolean(),
})

/**
 * Meeting minutes (docs/adr/0009-comptes-rendus.md): meetings of a project with their
 * notes (a `minutes` document, live), participants, agenda, decisions and actions. The
 * team writes, the direction reads, guests do not see the page.
 */
export function registerMeetingRoutes(router: Router, context: DocumentContext) {
  const { db, scope, audited, publish, notify, enqueueEmail, appUrl } = context
  const { slack, enqueueSlack } = context

  async function projectFor(res: Response, projectId: string) {
    const s = await scope(res)
    const { project, access } = await loadProject(db, s, projectId)
    if (!canReadDocuments(access)) throw new HttpError(404, 'not_found')
    return { s, project, access }
  }

  async function loadMeeting(projectId: string, meetingId: string, { trashed = false } = {}) {
    if (!UUID.test(meetingId)) throw new HttpError(404, 'not_found')
    const [found] = await db
      .select()
      .from(schema.meeting)
      .where(
        and(
          eq(schema.meeting.id, meetingId),
          eq(schema.meeting.projectId, projectId),
          trashed ? isNotNull(schema.meeting.deletedAt) : kept,
        ),
      )
      .limit(1)
    if (!found) throw new HttpError(404, 'not_found')
    return found
  }

  /** A meeting the caller may change (404 if invisible, 403 if read-only for them). */
  async function writableMeeting(
    res: Response,
    projectId: string,
    meetingId: string,
    options?: { trashed: boolean },
  ) {
    const found = await projectFor(res, projectId)
    const meeting = await loadMeeting(found.project.id, meetingId, options)
    if (!canEditMeeting(found.access, meeting, found.s.userId))
      throw new HttpError(403, 'forbidden')
    if (isReadOnly(found.project.status)) throw new HttpError(409, 'project_closed')
    return { ...found, meeting }
  }

  function changed(organizationId: string, projectId: string, meetingId?: string) {
    publish(organizationId, { type: 'meeting.changed', projectId, meetingId })
  }

  /** The members of the project, with their role: who may be asked to a meeting or given an action. */
  async function members(projectId: string) {
    return db
      .select({
        id: schema.user.id,
        name: schema.user.name,
        image: schema.user.image,
        role: schema.projectMember.role,
      })
      .from(schema.projectMember)
      .innerJoin(schema.user, eq(schema.user.id, schema.projectMember.userId))
      .where(eq(schema.projectMember.projectId, projectId))
      .orderBy(asc(schema.user.name))
  }

  /** Everyone named is a member of the project (an action's owner is not a guest). */
  async function checkPeople(projectId: string, ids: string[], { team = false } = {}) {
    const wanted = [...new Set(ids)]
    if (wanted.length === 0) return
    const known = await members(projectId)
    for (const id of wanted) {
      const member = known.find((m) => m.id === id)
      if (!member || (team && member.role === 'guest')) throw new HttpError(400, 'not_a_member')
    }
  }

  async function count(table: 'agenda' | 'decisions' | 'actions', meetingId: string) {
    const target = {
      agenda: schema.meetingAgendaItem,
      decisions: schema.meetingDecision,
      actions: schema.meetingAction,
    }[table]
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(target)
      .where(eq(target.meetingId, meetingId))
    return row?.n ?? 0
  }

  const taskColumns = {
    id: schema.task.id,
    number: schema.task.number,
    title: schema.task.title,
    status: schema.task.status,
    assigneeId: schema.task.assigneeId,
    dueDate: schema.task.dueDate,
    deletedAt: schema.task.deletedAt,
  }

  /** An action as the page shows it: once a task stands for it, the task is the source. */
  function shapeAction(
    { action, task }: { action: typeof schema.meetingAction.$inferSelect; task: LinkedTask | null },
    projectCode: string,
    person: (id: string | null) => { name: string; image: string | null } | null,
  ) {
    // A task in the trash no longer stands for the action.
    const linked = task && !task.deletedAt ? task : null
    const assigneeId = linked ? linked.assigneeId : action.assigneeId
    return {
      id: action.id,
      blockId: action.blockId,
      body: linked ? linked.title : action.body,
      assigneeId,
      assigneeName: person(assigneeId)?.name ?? null,
      assigneeImage: person(assigneeId)?.image ?? null,
      dueDate: linked ? linked.dueDate : action.dueDate,
      done: linked ? linked.status === 'done' : action.done,
      task: linked
        ? { id: linked.id, key: taskKey(projectCode, linked.number), status: linked.status }
        : null,
    }
  }

  /** What a series adds to a meeting: its rhythm, the next one, and what earlier ones left undone. */
  async function followUp(
    projectCode: string,
    meeting: typeof schema.meeting.$inferSelect,
    person: (id: string | null) => { name: string; image: string | null } | null,
  ) {
    if (!meeting.seriesId) return { series: null, next: null, carried: [] }
    const inSeries = and(eq(schema.meeting.seriesId, meeting.seriesId), kept)
    const [[series], [following], earlier] = await Promise.all([
      db
        .select({ cadence: schema.meetingSeries.cadence })
        .from(schema.meetingSeries)
        .where(eq(schema.meetingSeries.id, meeting.seriesId))
        .limit(1),
      db
        .select({ id: schema.meeting.id })
        .from(schema.meeting)
        .where(and(inSeries, gt(schema.meeting.startsAt, meeting.startsAt)))
        .orderBy(asc(schema.meeting.startsAt))
        .limit(1),
      db
        .select({
          id: schema.meeting.id,
          title: schema.meeting.title,
          startsAt: schema.meeting.startsAt,
        })
        .from(schema.meeting)
        .where(and(inSeries, lt(schema.meeting.startsAt, meeting.startsAt)))
        .orderBy(asc(schema.meeting.startsAt)),
    ])
    const rows = earlier.length
      ? await db
          .select({ action: schema.meetingAction, task: taskColumns })
          .from(schema.meetingAction)
          .leftJoin(schema.task, eq(schema.task.id, schema.meetingAction.taskId))
          .where(
            inArray(
              schema.meetingAction.meetingId,
              earlier.map((m) => m.id),
            ),
          )
          .orderBy(asc(schema.meetingAction.createdAt), asc(schema.meetingAction.position))
      : []
    const carried = rows
      .map((row) => ({
        ...shapeAction(row, projectCode, person),
        from: earlier.find((m) => m.id === row.action.meetingId)!,
      }))
      .filter((action) => !action.done)
      .slice(0, MAX_MEETING_ITEMS)
    return {
      series: series ? { cadence: series.cadence } : null,
      next: following ? { id: following.id } : null,
      carried,
    }
  }

  async function detail(
    projectId: string,
    projectCode: string,
    meeting: typeof schema.meeting.$inferSelect,
  ) {
    const [attendeeRows, agendaRows, decisionRows, actionRows] = await Promise.all([
      db
        .select({
          userId: schema.meetingAttendee.userId,
          status: schema.meetingAttendee.status,
        })
        .from(schema.meetingAttendee)
        .where(eq(schema.meetingAttendee.meetingId, meeting.id)),
      db
        .select()
        .from(schema.meetingAgendaItem)
        .where(eq(schema.meetingAgendaItem.meetingId, meeting.id))
        .orderBy(asc(schema.meetingAgendaItem.position)),
      db
        .select()
        .from(schema.meetingDecision)
        .where(eq(schema.meetingDecision.meetingId, meeting.id))
        .orderBy(asc(schema.meetingDecision.position)),
      db
        .select({ action: schema.meetingAction, task: taskColumns })
        .from(schema.meetingAction)
        .leftJoin(schema.task, eq(schema.task.id, schema.meetingAction.taskId))
        .where(eq(schema.meetingAction.meetingId, meeting.id))
        .orderBy(asc(schema.meetingAction.position)),
    ])
    const people = await members(projectId)
    const person = (id: string | null) => people.find((p) => p.id === id) ?? null
    const { series, next, carried } = await followUp(projectCode, meeting, person)
    return {
      meeting: {
        id: meeting.id,
        documentId: meeting.documentId,
        title: meeting.title,
        startsAt: meeting.startsAt,
        endsAt: meeting.endsAt,
        location: meeting.location,
        status: meeting.status,
        startedAt: meeting.startedAt,
        finishedAt: meeting.finishedAt,
        minutesSentAt: meeting.minutesSentAt,
        createdBy: meeting.createdBy,
      },
      series,
      next,
      carried,
      people,
      attendees: attendeeRows.map((row) => ({
        userId: row.userId,
        status: row.status,
        name: person(row.userId)?.name ?? '',
        image: person(row.userId)?.image ?? null,
      })),
      agenda: agendaRows.map((row) => ({
        id: row.id,
        title: row.title,
        presenterId: row.presenterId,
        presenterName: person(row.presenterId)?.name ?? null,
        done: row.done,
        /** The Slack message it was kept from. */
        source: row.source && {
          permalink: row.source.permalink,
          channelName: row.source.channelName,
          authorName: row.source.authorName,
        },
      })),
      decisions: decisionRows.map((row) => ({
        id: row.id,
        blockId: row.blockId,
        body: row.body,
        authorId: row.authorId,
        authorName: person(row.authorId)?.name ?? null,
      })),
      actions: actionRows.map((row) => shapeAction(row, projectCode, person)),
    }
  }

  router.get('/:projectId/meetings', async (req, res) => {
    const { s, project, access } = await projectFor(res, req.params.projectId)
    const rows = await db
      .select()
      .from(schema.meeting)
      .where(and(eq(schema.meeting.projectId, project.id), kept))
      .orderBy(desc(schema.meeting.startsAt))
    const ids = rows.map((row) => row.id)
    const tally = async (
      table:
        | typeof schema.meetingAgendaItem
        | typeof schema.meetingDecision
        | typeof schema.meetingAction,
    ) =>
      ids.length
        ? db
            .select({ meetingId: table.meetingId, n: sql<number>`count(*)::int` })
            .from(table)
            .where(inArray(table.meetingId, ids))
            .groupBy(table.meetingId)
        : []
    const [agenda, decisions, actions] = await Promise.all([
      tally(schema.meetingAgendaItem),
      tally(schema.meetingDecision),
      tally(schema.meetingAction),
    ])
    const by = (list: { meetingId: string | null; n: number }[], id: string) =>
      list.find((row) => row.meetingId === id)?.n ?? 0
    res.json({
      canEdit:
        canEditMeeting(access, { status: 'planned', createdBy: s.userId }, s.userId) &&
        !isReadOnly(project.status),
      meetings: rows.map((row) => ({
        id: row.id,
        title: row.title,
        startsAt: row.startsAt,
        endsAt: row.endsAt,
        status: row.status,
        startedAt: row.startedAt,
        agenda: by(agenda, row.id),
        decisions: by(decisions, row.id),
        actions: by(actions, row.id),
      })),
    })
  })

  /**
   * The decisions of every meeting of the project, the latest meeting first (ADR 0009,
   * point 9). The page searches them itself: a project holds a few hundred at most.
   */
  router.get('/:projectId/decisions', async (req, res) => {
    const { project, access } = await projectFor(res, req.params.projectId)
    const rows = await db
      .select({
        id: schema.meetingDecision.id,
        body: schema.meetingDecision.body,
        authorId: schema.meetingDecision.authorId,
        source: schema.meetingDecision.source,
        createdAt: schema.meetingDecision.createdAt,
        meeting: {
          id: schema.meeting.id,
          title: schema.meeting.title,
          startsAt: schema.meeting.startsAt,
        },
      })
      .from(schema.meetingDecision)
      // A decision kept from Slack has no meeting: it takes its place by its own date.
      .leftJoin(schema.meeting, eq(schema.meeting.id, schema.meetingDecision.meetingId))
      .where(and(eq(schema.meetingDecision.projectId, project.id), kept))
      .orderBy(
        desc(sql`coalesce(${schema.meeting.startsAt}, ${schema.meetingDecision.createdAt})`),
        asc(schema.meetingDecision.position),
      )
      .limit(1000)
    const people = await members(project.id)
    const ids = [...new Set(rows.flatMap((row) => (row.meeting ? [row.meeting.id] : [])))]
    const attending = ids.length
      ? await db
          .select({ meetingId: schema.meetingAttendee.meetingId, n: sql<number>`count(*)::int` })
          .from(schema.meetingAttendee)
          .where(inArray(schema.meetingAttendee.meetingId, ids))
          .groupBy(schema.meetingAttendee.meetingId)
      : []
    res.json({
      // For the decisions kept from Slack, removed from here.
      canEdit: canEditTasks(access) && !isReadOnly(project.status),
      decisions: rows.map(({ authorId, meeting, ...row }) => {
        const author = people.find((p) => p.id === authorId)
        return {
          ...row,
          authorName: author?.name ?? null,
          authorImage: author?.image ?? null,
          meeting: meeting && {
            ...meeting,
            participants: attending.find((a) => a.meetingId === meeting.id)?.n ?? 0,
          },
        }
      }),
    })
  })

  /** Removes a decision kept from Slack by mistake: it has no notes to take it out of. */
  router.delete('/:projectId/decisions/:decisionId', async (req, res) => {
    const { s, project, access } = await projectFor(res, req.params.projectId)
    if (!canEditTasks(access)) throw new HttpError(403, 'forbidden')
    if (isReadOnly(project.status)) throw new HttpError(409, 'project_closed')
    if (!UUID.test(req.params.decisionId)) throw new HttpError(404, 'not_found')
    await audited(req, res, s, async (tx) => {
      const [removed] = await tx
        .delete(schema.meetingDecision)
        .where(
          and(
            eq(schema.meetingDecision.id, req.params.decisionId),
            eq(schema.meetingDecision.projectId, project.id),
            isNull(schema.meetingDecision.meetingId),
          ),
        )
        .returning()
      if (!removed) throw new HttpError(404, 'not_found')
      return {
        result: undefined,
        entry: {
          action: 'decision.deleted',
          targetType: 'decision',
          targetId: removed.id,
          metadata: { projectId: project.id, body: removed.body },
        },
      }
    })
    publish(s.organizationId, { type: 'meeting.changed', projectId: project.id })
    res.status(204).end()
  })

  router.post('/:projectId/meetings', async (req, res) => {
    const body = parseBody(
      meetingFields
        .partial({ endsAt: true, location: true })
        .extend({ attendees: attendees.optional() }),
      req.body,
    )
    const { s, project, access } = await projectFor(res, req.params.projectId)
    if (!canEditMeeting(access, { status: 'planned', createdBy: s.userId }, s.userId)) {
      throw new HttpError(403, 'forbidden')
    }
    if (isReadOnly(project.status)) throw new HttpError(409, 'project_closed')
    const invited = body.attendees ?? [{ userId: s.userId, status: 'invited' as const }]
    await checkPeople(
      project.id,
      invited.map((a) => a.userId),
    )
    const created = await db.transaction(async (tx) => {
      const [document] = await tx
        .insert(schema.document)
        .values({
          organizationId: s.organizationId,
          projectId: project.id,
          kind: 'minutes',
          title: body.title,
          content: minutesTemplate(),
          createdBy: s.userId,
          updatedBy: s.userId,
        })
        .returning({ id: schema.document.id })
      const [row] = await tx
        .insert(schema.meeting)
        .values({
          organizationId: s.organizationId,
          projectId: project.id,
          documentId: document!.id,
          title: body.title,
          startsAt: body.startsAt,
          endsAt: meetingEnd(body.startsAt, body.endsAt ?? null),
          location: body.location ?? null,
          createdBy: s.userId,
        })
        .returning()
      if (invited.length > 0) {
        await tx.insert(schema.meetingAttendee).values(
          invited.map((a) => ({
            organizationId: s.organizationId,
            projectId: project.id,
            meetingId: row!.id,
            userId: a.userId,
            status: a.status,
          })),
        )
      }
      return row!
    })
    changed(s.organizationId, project.id, created.id)
    res.status(201).json({ id: created.id })
  })

  router.get('/:projectId/meetings/:meetingId', async (req, res) => {
    const { s, project, access } = await projectFor(res, req.params.projectId)
    const meeting = await loadMeeting(project.id, req.params.meetingId)
    const channels = slack ? await minutesSlack(db, s.organizationId, meeting) : null
    res.json({
      ...(await detail(project.id, project.code, meeting)),
      /** Where the minutes go in Slack; null when it is not connected. */
      slack: channels && {
        proposed: channels.proposed,
        publication: channels.publication,
        canChoose: canEditProject(access),
      },
      canEdit: canEditMeeting(access, meeting, s.userId) && !isReadOnly(project.status),
      /** May prepare the next meeting: the team, even when this one is over and closed to them. */
      canPlan:
        canEditMeeting(access, { status: 'planned', createdBy: s.userId }, s.userId) &&
        !isReadOnly(project.status),
    })
  })

  router.patch('/:projectId/meetings/:meetingId', async (req, res) => {
    const body = parseBody(meetingFields.partial(), req.body)
    const { s, project, meeting } = await writableMeeting(
      res,
      req.params.projectId,
      req.params.meetingId,
    )
    const startsAt = body.startsAt ?? meeting.startsAt
    const endsAt = meetingEnd(
      startsAt,
      body.endsAt !== undefined ? body.endsAt : body.startsAt ? null : meeting.endsAt,
    )
    await db.transaction(async (tx) => {
      await tx
        .update(schema.meeting)
        .set({
          ...(body.title !== undefined && { title: body.title }),
          ...(body.location !== undefined && { location: body.location }),
          startsAt,
          endsAt,
        })
        .where(eq(schema.meeting.id, meeting.id))
      if (body.title !== undefined) {
        await tx
          .update(schema.document)
          .set({ title: body.title })
          .where(eq(schema.document.id, meeting.documentId))
      }
    })
    changed(s.organizationId, project.id, meeting.id)
    res.status(204).end()
  })

  router.delete('/:projectId/meetings/:meetingId', async (req, res) => {
    const { s, project, meeting } = await writableMeeting(
      res,
      req.params.projectId,
      req.params.meetingId,
    )
    await audited(req, res, s, async (tx) => {
      // To the trash: notes, agenda, decisions and actions wait with it; its tasks stay.
      await tx
        .update(schema.meeting)
        .set({ deletedAt: new Date(), deletedBy: s.userId })
        .where(eq(schema.meeting.id, meeting.id))
      return {
        result: undefined,
        entry: {
          action: 'meeting.deleted',
          targetType: 'meeting',
          targetId: meeting.id,
          metadata: { projectId: project.id, title: meeting.title },
        },
      }
    })
    changed(s.organizationId, project.id)
    // Refreshes the trash, and closes the notes still open elsewhere.
    notify(s, project.id)
    res.status(204).end()
  })

  router.post('/:projectId/meetings/:meetingId/restore', async (req, res) => {
    const { s, project, meeting } = await writableMeeting(
      res,
      req.params.projectId,
      req.params.meetingId,
      { trashed: true },
    )
    await audited(req, res, s, async (tx) => {
      await tx
        .update(schema.meeting)
        .set({ deletedAt: null, deletedBy: null })
        .where(eq(schema.meeting.id, meeting.id))
      return {
        result: undefined,
        entry: {
          action: 'meeting.restored',
          targetType: 'meeting',
          targetId: meeting.id,
          metadata: { projectId: project.id, title: meeting.title },
        },
      }
    })
    changed(s.organizationId, project.id, meeting.id)
    notify(s, project.id)
    res.status(204).end()
  })

  /** A zone the runtime knows, else UTC: the hours of the e-mail are told in the sender's. */
  const knownZone = (zone: string | undefined) => {
    try {
      return zone
        ? new Intl.DateTimeFormat('fr-FR', { timeZone: zone }).resolvedOptions().timeZone
        : 'UTC'
    } catch {
      return 'UTC'
    }
  }

  router.post('/:projectId/meetings/:meetingId/status', async (req, res) => {
    const body = parseBody(z.object({ status: z.enum(MEETING_STATUSES) }), req.body)
    const { s, project, meeting } = await writableMeeting(
      res,
      req.params.projectId,
      req.params.meetingId,
    )
    if (!canMoveMeeting(meeting.status, body.status)) {
      throw new HttpError(409, 'invalid_transition')
    }
    const now = new Date()
    await db
      .update(schema.meeting)
      .set(
        body.status === 'done'
          ? { status: 'done', finishedAt: now, finishedBy: s.userId }
          : body.status === 'live'
            ? // Started, or reopened: the first start keeps its hour.
              {
                status: 'live',
                startedAt: meeting.startedAt ?? now,
                finishedAt: null,
                finishedBy: null,
              }
            : { status: 'planned', startedAt: null, finishedAt: null, finishedBy: null },
      )
      .where(eq(schema.meeting.id, meeting.id))
    changed(s.organizationId, project.id, meeting.id)
    res.status(204).end()
  })

  /**
   * The channel the sender asked for: the proposed one for anyone who writes, another one
   * for who manages the project (ADR 0010, point 15).
   */
  async function minutesChannel(
    organizationId: string,
    meeting: typeof schema.meeting.$inferSelect,
    channelId: string,
    canChoose: boolean,
  ) {
    const channels = slack ? await minutesSlack(db, organizationId, meeting) : null
    if (!channels) throw new HttpError(409, 'slack_not_connected')
    let channel = channels.proposed?.id === channelId ? channels.proposed : null
    if (!channel) {
      if (!canChoose) throw new HttpError(403, 'forbidden')
      const api = await createSlackApi(db, slack!, organizationId)
      if (!api) throw new HttpError(409, 'slack_not_connected')
      const listed = await api.channels().catch(() => {
        throw new HttpError(502, 'slack_unreachable')
      })
      const found = listed.find((c) => c.id === channelId)
      if (!found) throw new HttpError(400, 'slack_channel_not_found')
      channel = { id: found.id, name: found.name }
    }
    return { channel, otherChannel: channel.id !== channels.projectChannelId }
  }

  /**
   * Sends the minutes (decisions and actions left, never the notes) by e-mail to some of
   * the participants, to a Slack channel, or both, as often as asked: the page shows who
   * gets it before it goes. Answers how many mails were queued; nothing queued at all is
   * an error, so nobody believes it left.
   */
  router.post('/:projectId/meetings/:meetingId/minutes', async (req, res) => {
    const body = parseBody(
      z
        .object({
          userIds: z.array(z.string().min(1)).max(MAX_MEETING_ITEMS),
          timeZone: z.string().max(64).optional(),
          slackChannelId: z.string().min(1).max(40).optional(),
        })
        .refine((value) => value.userIds.length > 0 || value.slackChannelId),
      req.body,
    )
    const { s, project, access } = await projectFor(res, req.params.projectId)
    if (!canEditMeeting(access, { status: 'planned', createdBy: s.userId }, s.userId)) {
      throw new HttpError(403, 'forbidden')
    }
    const meeting = await loadMeeting(project.id, req.params.meetingId)
    // Checked before anything leaves: a refused channel sends no mail either.
    const publishTo = body.slackChannelId
      ? await minutesChannel(s.organizationId, meeting, body.slackChannelId, canEditProject(access))
      : null
    const rows = body.userIds.length
      ? await db
          .select({
            id: schema.user.id,
            name: schema.user.name,
            email: schema.user.email,
            role: schema.projectMember.role,
          })
          .from(schema.meetingAttendee)
          .innerJoin(schema.user, eq(schema.user.id, schema.meetingAttendee.userId))
          .leftJoin(
            schema.projectMember,
            and(
              eq(schema.projectMember.projectId, meeting.projectId),
              eq(schema.projectMember.userId, schema.meetingAttendee.userId),
            ),
          )
          .where(
            and(
              eq(schema.meetingAttendee.meetingId, meeting.id),
              inArray(schema.meetingAttendee.userId, body.userIds),
            ),
          )
      : []
    // Only participants: the page cannot send the minutes to someone who was not there.
    if (rows.length !== new Set(body.userIds).size) throw new HttpError(400, 'not_a_member')
    const { decisions, actions } = await detail(project.id, project.code, meeting)
    const left = actions.filter((action) => !action.done)
    const timeZone = knownZone(body.timeZone)
    const senderName = sessionOf(res).user.name
    const meetingUrl = `${appUrl}/projets/${project.id}/comptes-rendus?reunion=${meeting.id}`
    const results = await Promise.allSettled(
      rows.map((person) =>
        enqueueEmail({
          template: 'meeting-minutes',
          to: person.email,
          data: {
            name: person.name,
            senderName,
            projectName: project.name,
            meetingTitle: meeting.title,
            startsAt: meeting.startsAt.toISOString(),
            endsAt: meeting.endsAt.toISOString(),
            timeZone,
            decisions: decisions.map((decision) => decision.body),
            actions: left.map((action) => ({
              body: action.body,
              assigneeName: action.assigneeName,
              dueDate: action.dueDate,
              mine: action.assigneeId === person.id,
            })),
            // A guest does not see the meeting page: no link.
            url: person.role && person.role !== 'guest' ? meetingUrl : null,
          },
        }),
      ),
    )
    const sent = results.filter((result) => result.status === 'fulfilled').length
    for (const result of results) {
      if (result.status === 'rejected')
        console.error('meeting minutes email not queued', result.reason)
    }
    if (rows.length > 0 && sent === 0) throw new HttpError(502, 'email_unavailable')
    if (sent > 0) {
      await db
        .update(schema.meeting)
        .set({ minutesSentAt: new Date() })
        .where(eq(schema.meeting.id, meeting.id))
    }

    let published: 'queued' | 'failed' | null = null
    if (publishTo) {
      await recordMinutesRequest(db, {
        organizationId: s.organizationId,
        meetingId: meeting.id,
        ...publishTo,
      })
      try {
        await enqueueSlack({
          type: 'minutes',
          organizationId: s.organizationId,
          meetingId: meeting.id,
          minutes: {
            meetingTitle: meeting.title,
            projectName: project.name,
            startsAt: meeting.startsAt.toISOString(),
            timeZone,
            decisions: decisions.map((decision) => decision.body),
            actions: left.map(({ body, assigneeName, dueDate }) => ({
              body,
              assigneeName,
              dueDate,
            })),
            url: meetingUrl,
          },
        })
        published = 'queued'
      } catch (error) {
        console.error('slack minutes not queued', error)
        await markMinutesNotQueued(db, meeting.id)
        published = 'failed'
      }
    }
    changed(s.organizationId, project.id, meeting.id)
    if (sent === 0 && published === 'failed') throw new HttpError(502, 'slack_unavailable')
    res.json({ sent, failed: rows.length - sent, ...(published && { slack: published }) })
  })

  router.put('/:projectId/meetings/:meetingId/attendees', async (req, res) => {
    const body = parseBody(z.object({ attendees }), req.body)
    const { s, project, meeting } = await writableMeeting(
      res,
      req.params.projectId,
      req.params.meetingId,
    )
    await checkPeople(
      project.id,
      body.attendees.map((a) => a.userId),
    )
    const unique = [...new Map(body.attendees.map((a) => [a.userId, a])).values()]
    await db.transaction(async (tx) => {
      await tx
        .delete(schema.meetingAttendee)
        .where(eq(schema.meetingAttendee.meetingId, meeting.id))
      if (unique.length > 0) {
        await tx.insert(schema.meetingAttendee).values(
          unique.map((a) => ({
            organizationId: s.organizationId,
            projectId: project.id,
            meetingId: meeting.id,
            userId: a.userId,
            status: a.status,
          })),
        )
      }
    })
    changed(s.organizationId, project.id, meeting.id)
    res.status(204).end()
  })

  /**
   * "Préparer la prochaine réunion": the next one of the series (made on the first call),
   * with the same title, place and people and the agenda points left untreated. The
   * client says when, since the hour is local; the actions left undone are read, not copied.
   */
  router.post('/:projectId/meetings/:meetingId/next', async (req, res) => {
    const body = parseBody(
      z.object({ startsAt: when, endsAt: when.nullable(), cadence: z.enum(MEETING_CADENCES) }),
      req.body,
    )
    const { s, project, access } = await projectFor(res, req.params.projectId)
    if (!canEditMeeting(access, { status: 'planned', createdBy: s.userId }, s.userId)) {
      throw new HttpError(403, 'forbidden')
    }
    if (isReadOnly(project.status)) throw new HttpError(409, 'project_closed')
    const meeting = await loadMeeting(project.id, req.params.meetingId)
    if (body.startsAt <= meeting.startsAt) throw new HttpError(400, 'invalid_body')

    if (meeting.seriesId) {
      const [following] = await db
        .select({ id: schema.meeting.id })
        .from(schema.meeting)
        .where(
          and(
            eq(schema.meeting.seriesId, meeting.seriesId),
            gt(schema.meeting.startsAt, meeting.startsAt),
            kept,
          ),
        )
        .orderBy(asc(schema.meeting.startsAt))
        .limit(1)
      // Already prepared (a second click, someone else): open it rather than make another.
      if (following) {
        res.json({ id: following.id })
        return
      }
    }

    const people = await members(project.id)
    const [attendeeRows, agendaRows] = await Promise.all([
      db
        .select({ userId: schema.meetingAttendee.userId })
        .from(schema.meetingAttendee)
        .where(eq(schema.meetingAttendee.meetingId, meeting.id)),
      db
        .select()
        .from(schema.meetingAgendaItem)
        .where(
          and(
            eq(schema.meetingAgendaItem.meetingId, meeting.id),
            eq(schema.meetingAgendaItem.done, false),
          ),
        )
        .orderBy(asc(schema.meetingAgendaItem.position)),
    ])
    const stillThere = (id: string | null) => Boolean(id && people.some((p) => p.id === id))

    const created = await db.transaction(async (tx) => {
      let seriesId = meeting.seriesId
      if (seriesId) {
        await tx
          .update(schema.meetingSeries)
          .set({ cadence: body.cadence })
          .where(eq(schema.meetingSeries.id, seriesId))
      } else {
        const [series] = await tx
          .insert(schema.meetingSeries)
          .values({
            organizationId: s.organizationId,
            projectId: project.id,
            cadence: body.cadence,
            createdBy: s.userId,
          })
          .returning({ id: schema.meetingSeries.id })
        seriesId = series!.id
        await tx.update(schema.meeting).set({ seriesId }).where(eq(schema.meeting.id, meeting.id))
      }
      const [document] = await tx
        .insert(schema.document)
        .values({
          organizationId: s.organizationId,
          projectId: project.id,
          kind: 'minutes',
          title: meeting.title,
          content: minutesTemplate(),
          createdBy: s.userId,
          updatedBy: s.userId,
        })
        .returning({ id: schema.document.id })
      const [row] = await tx
        .insert(schema.meeting)
        .values({
          organizationId: s.organizationId,
          projectId: project.id,
          documentId: document!.id,
          seriesId,
          title: meeting.title,
          startsAt: body.startsAt,
          endsAt: meetingEnd(body.startsAt, body.endsAt),
          location: meeting.location,
          createdBy: s.userId,
        })
        .returning()
      const owners = {
        organizationId: s.organizationId,
        projectId: project.id,
        meetingId: row!.id,
      }
      const invited = attendeeRows.filter((a) => stillThere(a.userId))
      if (invited.length > 0) {
        await tx
          .insert(schema.meetingAttendee)
          .values(invited.map((a) => ({ ...owners, userId: a.userId, status: 'invited' as const })))
      }
      if (agendaRows.length > 0) {
        await tx.insert(schema.meetingAgendaItem).values(
          agendaRows.map((item, index) => ({
            ...owners,
            position: index + 1,
            title: item.title,
            presenterId: stillThere(item.presenterId) ? item.presenterId : null,
            source: item.source,
          })),
        )
      }
      return row!
    })
    changed(s.organizationId, project.id, created.id)
    res.status(201).json({ id: created.id })
  })

  /**
   * Ticks an action carried over from an earlier meeting. That meeting may be over, and
   * is then closed to most people: this changes nothing else of it.
   */
  router.put('/:projectId/meetings/:meetingId/actions/:actionId/done', async (req, res) => {
    const body = parseBody(z.object({ done: z.boolean() }), req.body)
    const { s, project, access } = await projectFor(res, req.params.projectId)
    if (!canEditMeeting(access, { status: 'planned', createdBy: s.userId }, s.userId)) {
      throw new HttpError(403, 'forbidden')
    }
    if (isReadOnly(project.status)) throw new HttpError(409, 'project_closed')
    const meeting = await loadMeeting(project.id, req.params.meetingId)
    if (!UUID.test(req.params.actionId)) throw new HttpError(404, 'not_found')
    const [action] = await db
      .select({ taskId: schema.meetingAction.taskId })
      .from(schema.meetingAction)
      .where(
        and(
          eq(schema.meetingAction.id, req.params.actionId),
          eq(schema.meetingAction.meetingId, meeting.id),
        ),
      )
      .limit(1)
    if (!action) throw new HttpError(404, 'not_found')
    // With a task, the task is ticked (the board), not the action.
    if (action.taskId) throw new HttpError(409, 'has_a_task')
    await db
      .update(schema.meetingAction)
      .set({ done: body.done })
      .where(eq(schema.meetingAction.id, req.params.actionId))
    changed(s.organizationId, project.id)
    res.status(204).end()
  })

  /** The path of these routes is built, so Express cannot type its parameters. */
  const ids = (req: { params: unknown }) =>
    req.params as { projectId: string; meetingId: string; itemId: string }

  /**
   * Agenda, decisions and actions: the same three routes each (add at the end, change, remove).
   * The three tables share their columns, but Drizzle cannot type a write to a union of
   * tables: hence `as never` on insert and update.
   */
  function listRoutes<C, U>(
    name: 'agenda' | 'decisions' | 'actions',
    table:
      typeof schema.meetingAgendaItem | typeof schema.meetingDecision | typeof schema.meetingAction,
    options: {
      /** What adding a row takes: the text, the rest defaults. */
      createFields: z.ZodType<C>
      /** What a change may hold: any of the fields. */
      changeFields: z.ZodType<U>
      /** What a new row holds beyond the fields. */
      create: (body: C, userId: string) => Record<string, unknown>
      check?: (projectId: string, body: C | U) => Promise<void>
    },
  ) {
    const base = `/:projectId/meetings/:meetingId/${name}`
    router.post(base, async (req, res) => {
      const body = parseBody(options.createFields, req.body)
      const { s, project, meeting } = await writableMeeting(
        res,
        ids(req).projectId,
        ids(req).meetingId,
      )
      if ((await count(name, meeting.id)) >= MAX_MEETING_ITEMS) {
        throw new HttpError(409, 'too_many_items')
      }
      await options.check?.(project.id, body)
      const [last] = await db
        .select({ position: sql<number>`coalesce(max(${table.position}), 0)::int` })
        .from(table)
        .where(eq(table.meetingId, meeting.id))
      const [row] = await db
        .insert(table)
        .values({
          organizationId: s.organizationId,
          projectId: project.id,
          meetingId: meeting.id,
          position: (last?.position ?? 0) + 1,
          ...options.create(body, s.userId),
        } as never)
        .returning({ id: table.id })
      changed(s.organizationId, project.id, meeting.id)
      res.status(201).json({ id: row!.id })
    })

    router.patch(`${base}/:itemId`, async (req, res) => {
      const body = parseBody(options.changeFields, req.body)
      const { s, project, meeting } = await writableMeeting(
        res,
        ids(req).projectId,
        ids(req).meetingId,
      )
      if (!UUID.test(ids(req).itemId)) throw new HttpError(404, 'not_found')
      await options.check?.(project.id, body)
      const updated = await db
        .update(table)
        .set(body as never)
        .where(and(eq(table.id, ids(req).itemId), eq(table.meetingId, meeting.id)))
        .returning({ id: table.id })
      if (updated.length === 0) throw new HttpError(404, 'not_found')
      changed(s.organizationId, project.id, meeting.id)
      res.status(204).end()
    })

    router.delete(`${base}/:itemId`, async (req, res) => {
      const { s, project, meeting } = await writableMeeting(
        res,
        ids(req).projectId,
        ids(req).meetingId,
      )
      if (!UUID.test(ids(req).itemId)) throw new HttpError(404, 'not_found')
      await db
        .delete(table)
        .where(and(eq(table.id, ids(req).itemId), eq(table.meetingId, meeting.id)))
      changed(s.organizationId, project.id, meeting.id)
      res.status(204).end()
    })
  }

  listRoutes('agenda', schema.meetingAgendaItem, {
    createFields: agendaFields.partial().required({ title: true }),
    changeFields: agendaFields.partial(),
    create: (body) => ({
      title: body.title,
      presenterId: body.presenterId ?? null,
      done: body.done ?? false,
    }),
    check: (projectId, body) => checkPeople(projectId, body.presenterId ? [body.presenterId] : []),
  })
  listRoutes('decisions', schema.meetingDecision, {
    createFields: decisionFields,
    changeFields: decisionFields.partial(),
    create: (body, userId) => ({ body: body.body, authorId: userId }),
  })
  listRoutes('actions', schema.meetingAction, {
    createFields: actionFields.partial().required({ body: true }),
    changeFields: actionFields.partial(),
    create: (body) => ({
      body: body.body,
      assigneeId: body.assigneeId ?? null,
      dueDate: body.dueDate ?? null,
      done: body.done ?? false,
    }),
    check: (projectId, body) =>
      checkPeople(projectId, body.assigneeId ? [body.assigneeId] : [], { team: true }),
  })

  /** Makes a task of each action that has none yet: the next numbers, in the phase in progress. */
  async function makeTasks(
    tx: Tx,
    project: { id: string; organizationId: string; code: string },
    meeting: { id: string; title: string },
    actionIds: string[] | null,
    userId: string,
  ) {
    const actions = await tx
      .select()
      .from(schema.meetingAction)
      .where(
        and(
          eq(schema.meetingAction.meetingId, meeting.id),
          isNull(schema.meetingAction.taskId),
          actionIds ? inArray(schema.meetingAction.id, actionIds) : undefined,
        ),
      )
      .orderBy(asc(schema.meetingAction.position))
    if (actions.length === 0) return 0
    const [current] = await tx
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
    const [{ last } = { last: null }] = await tx
      .select({ last: sql<number | null>`max(${schema.task.rank})` })
      .from(schema.task)
      .where(and(eq(schema.task.projectId, project.id), eq(schema.task.status, 'todo')))
    const tasks = await insertTasks(
      tx,
      project,
      actions.map((action, index) => ({
        title: action.body,
        description: null,
        status: 'todo' as const,
        priority: 'none' as const,
        assigneeId: action.assigneeId,
        dueDate: action.dueDate,
        phaseId: current?.id ?? null,
        labels: [],
        rank: (last ?? 0) + index + 1,
        criterionId: null,
        createdBy: userId,
        completedAt: null,
      })),
    )
    for (const [index, task] of tasks.entries()) {
      await tx.insert(schema.taskEvent).values({
        organizationId: task.organizationId,
        projectId: task.projectId,
        taskId: task.id,
        actorId: userId,
        kind: 'created',
        data: { meetingId: meeting.id, meeting: meeting.title },
        createdAt: sql`clock_timestamp()`,
      })
      await tx
        .update(schema.meetingAction)
        .set({ taskId: task.id })
        .where(eq(schema.meetingAction.id, actions[index]!.id))
    }
    return tasks.length
  }

  router.post('/:projectId/meetings/:meetingId/actions/tasks', async (req, res) => {
    const { s, project, meeting } = await writableMeeting(
      res,
      req.params.projectId,
      req.params.meetingId,
    )
    const created = await db.transaction((tx) => makeTasks(tx, project, meeting, null, s.userId))
    changed(s.organizationId, project.id, meeting.id)
    notify(s, project.id)
    res.status(201).json({ created })
  })

  router.post('/:projectId/meetings/:meetingId/actions/:actionId/task', async (req, res) => {
    const { s, project, meeting } = await writableMeeting(
      res,
      req.params.projectId,
      req.params.meetingId,
    )
    if (!UUID.test(req.params.actionId)) throw new HttpError(404, 'not_found')
    const created = await db.transaction((tx) =>
      makeTasks(tx, project, meeting, [req.params.actionId], s.userId),
    )
    if (created === 0) throw new HttpError(409, 'already_a_task')
    changed(s.organizationId, project.id, meeting.id)
    notify(s, project.id)
    res.status(201).json({ created })
  })
}
