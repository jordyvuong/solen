import {
  AGENDA_ITEM_MAX,
  canEditMeeting,
  canEditTasks,
  DECISION_MAX,
  escapeSlack,
  EVIDENCE_TITLE_MAX,
  isIsoDate,
  isOrgRole,
  isProjectRole,
  MAX_MEETING_ITEMS,
  meetingsToPrepare,
  SLACK_KEEP_KINDS,
  SLACK_SHORTCUT,
  slackMentions,
  slackPermalink,
  slackText,
  TASK_TITLE_MAX,
  taskKey,
  truncate,
  type SlackKeepKind,
} from '@repo/core'
import { schema, type Database, type SlackSource } from '@repo/db'
import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm'
import { twoFactorSetupRequired } from '../auth/membership'
import { UUID } from '../http/ids'
import { loadProject, type Scope } from '../http/projects'
import { insertTasks } from '../http/tasks'
import type { Publish } from '../routes/projects'
import type { SlackApi, SlackGateway, SlackInteraction } from './gateway'
import { createSlackApi } from './stored'
import { KEEP_VIEW, keepView, noticeView, type KeepContext, type KeepForm } from './views'

/** The parts of Slack's payloads read here. */
interface Payload {
  type: string
  callback_id?: string
  trigger_id?: string
  response_url?: string
  user: { id: string }
  team?: { domain?: string }
  channel?: { id: string; name: string }
  message?: { ts: string; thread_ts?: string; text?: string; user?: string; username?: string }
  view?: {
    id: string
    callback_id?: string
    private_metadata?: string
    state: { values: Record<string, Record<string, Field>> }
  }
}

/** Zone told by Slack for the person, when it is one; else the French one. */
function zoneOf(timeZone: string | null) {
  try {
    if (timeZone) return new Intl.DateTimeFormat('fr-FR', { timeZone }).resolvedOptions().timeZone
  } catch {
    // An unknown zone name: fall back.
  }
  return 'Europe/Paris'
}

/** "Point hebdo · jeu. 10 déc., 10:00", the date kept when the title is long. */
function meetingLabel(meeting: { title: string; startsAt: Date }, timeZone: string) {
  const when = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(meeting.startsAt)
  // Slack caps an option's label at 75 characters.
  return `${truncate(meeting.title, 72 - when.length)} · ${when}`
}

interface Field {
  value?: string | null
  selected_date?: string | null
  selected_option?: { value: string } | null
  selected_options?: { value: string }[]
}

const NO_ACCOUNT =
  'Aucun compte Solen vérifié ne correspond à votre adresse Slack. Demandez à un administrateur de vous inviter avec la même adresse.'
const NO_PROJECT = 'Vous ne pouvez écrire dans aucun projet ouvert de cette organisation.'
const NOT_ALLOWED = 'Vous ne pouvez plus écrire dans ce projet.'

/** « Garder dans Solen » (ADR 0010, points 10 to 13): a message becomes something of a project. */
export function createSlackCapture({
  db,
  gateway,
  serverSecret,
  publish,
  appUrl,
}: {
  db: Database
  gateway: SlackGateway
  serverSecret: string
  publish: Publish
  appUrl: string
}) {
  /**
   * Who clicked: the verified member of the organization with their Slack address
   * (point 8). Being in the channel gives no right.
   */
  async function scopeFor(
    api: SlackApi,
    organizationId: string,
    slackUserId: string,
  ): Promise<(Scope & { name: string; timeZone: string }) | null> {
    const { email, timeZone } = await api.user(slackUserId)
    if (!email) return null
    const [row] = await db
      .select({ user: schema.user, role: schema.member.role })
      .from(schema.user)
      .innerJoin(
        schema.member,
        and(
          eq(schema.member.userId, schema.user.id),
          eq(schema.member.organizationId, organizationId),
        ),
      )
      .where(
        and(
          eq(sql`lower(${schema.user.email})`, email.toLowerCase()),
          eq(schema.user.emailVerified, true),
        ),
      )
      .limit(1)
    if (!row || !isOrgRole(row.role)) return null
    if (await twoFactorSetupRequired(db, row.user, organizationId)) return null
    return {
      organizationId,
      userId: row.user.id,
      orgRole: row.role,
      name: row.user.name,
      timeZone: zoneOf(timeZone),
    }
  }

  /** The open projects the person may write in. */
  async function writableProjects(s: Scope) {
    const rows = await db
      .select({
        id: schema.project.id,
        name: schema.project.name,
        role: schema.projectMember.role,
      })
      .from(schema.project)
      .leftJoin(
        schema.projectMember,
        and(
          eq(schema.projectMember.projectId, schema.project.id),
          eq(schema.projectMember.userId, s.userId),
        ),
      )
      .where(
        and(
          eq(schema.project.organizationId, s.organizationId),
          isNull(schema.project.deletedAt),
          ne(schema.project.status, 'closed'),
        ),
      )
      .orderBy(asc(schema.project.name))
    return rows.filter((row) =>
      canEditTasks({
        orgRole: s.orgRole,
        projectRole: isProjectRole(row.role) ? row.role : null,
      }),
    )
  }

  async function criteriaOf(projectId: string) {
    return db
      .select({
        id: schema.phaseCriterion.id,
        label: schema.phaseCriterion.label,
        phase: schema.projectPhase.name,
      })
      .from(schema.phaseCriterion)
      .innerJoin(schema.projectPhase, eq(schema.projectPhase.id, schema.phaseCriterion.phaseId))
      .where(
        and(eq(schema.phaseCriterion.projectId, projectId), ne(schema.projectPhase.status, 'done')),
      )
      .orderBy(asc(schema.projectPhase.position), asc(schema.phaseCriterion.position))
      .limit(100)
  }

  async function meetingsOf(projectId: string) {
    const rows = await db
      .select()
      .from(schema.meeting)
      .where(
        and(
          eq(schema.meeting.projectId, projectId),
          isNull(schema.meeting.deletedAt),
          ne(schema.meeting.status, 'done'),
        ),
      )
    return meetingsToPrepare(rows, new Date()).slice(0, 20)
  }

  async function peopleOf(projectId: string) {
    return db
      .select({ id: schema.user.id, name: schema.user.name })
      .from(schema.projectMember)
      .innerJoin(schema.user, eq(schema.user.id, schema.projectMember.userId))
      .where(
        and(eq(schema.projectMember.projectId, projectId), ne(schema.projectMember.role, 'guest')),
      )
      .orderBy(asc(schema.user.name))
      .limit(100)
  }

  async function form(
    context: KeepContext,
    kind: SlackKeepKind,
    projects: { id: string; name: string }[],
    projectId: string,
    timeZone: string,
  ): Promise<KeepForm> {
    const [criteria, people, meetings] = await Promise.all([
      kind === 'proof' ? criteriaOf(projectId) : [],
      kind === 'task' ? peopleOf(projectId) : [],
      kind === 'agenda' ? meetingsOf(projectId) : [],
    ])
    return {
      context,
      kind,
      projectId,
      projects: projects.slice(0, 100).map((p) => ({ value: p.id, label: p.name })),
      criteria: criteria.map((c) => ({ value: c.id, label: `${c.phase} · ${c.label}` })),
      people: people.map((p) => ({ value: p.id, label: p.name })),
      meetings: meetings.map((m) => ({ value: m.id, label: meetingLabel(m, timeZone) })),
      meetingsUrl: `${appUrl}/projets/${projectId}/comptes-rendus`,
    }
  }

  /** The names behind the mentions of a message, best effort. */
  async function namesOf(api: SlackApi, raw: string) {
    const names = new Map<string, string>()
    await Promise.all(
      slackMentions(raw)
        .slice(0, 10)
        .map(async (id) => {
          const person = await api.user(id).catch(() => null)
          if (person?.name) names.set(id, person.name)
        }),
    )
    return names
  }

  async function open(api: SlackApi, organizationId: string, payload: Payload) {
    const { message, channel, trigger_id: triggerId } = payload
    if (!message || !channel || !triggerId) return
    const s = await scopeFor(api, organizationId, payload.user.id)
    if (!s) return api.openView(triggerId, noticeView(NO_ACCOUNT))
    const projects = await writableProjects(s)
    if (projects.length === 0) return api.openView(triggerId, noticeView(NO_PROJECT))

    const raw = message.text ?? ''
    const [names, author, linked] = await Promise.all([
      namesOf(api, raw),
      message.user ? api.user(message.user).catch(() => null) : null,
      db
        .select({
          projectId: schema.slackChannel.projectId,
          name: schema.slackChannel.channelName,
        })
        .from(schema.slackChannel)
        .where(
          and(
            eq(schema.slackChannel.organizationId, organizationId),
            eq(schema.slackChannel.channelId, channel.id),
          ),
        ),
    ])
    const context: KeepContext = {
      channelId: channel.id,
      // A private channel is called "privategroup" in the payload: the linked name is better.
      channelName: linked[0]?.name ?? channel.name,
      domain: payload.team?.domain ?? '',
      ts: message.ts,
      threadTs: message.thread_ts ?? message.ts,
      authorName: author?.name || message.username || null,
      text: truncate(slackText(raw, names), 1500),
      responseUrl: payload.response_url ?? '',
    }
    const proposed = projects.find((p) => linked.some((l) => l.projectId === p.id)) ?? projects[0]!
    await api.openView(
      triggerId,
      keepView(await form(context, 'decision', projects, proposed.id, s.timeZone)),
    )
  }

  /** The project or the kind changed in the modal: its fields follow. */
  async function change(api: SlackApi, organizationId: string, payload: Payload) {
    const view = payload.view!
    const s = await scopeFor(api, organizationId, payload.user.id)
    if (!s) return
    const projects = await writableProjects(s)
    const values = valuesOf(view.state.values)
    const kind = SLACK_KEEP_KINDS.find((k) => k === values.kind?.selected_option?.value)
    const projectId = values.project?.selected_option?.value
    if (!kind || !projects.some((p) => p.id === projectId)) return
    const context = JSON.parse(view.private_metadata ?? '{}') as KeepContext
    await api.updateView(
      view.id,
      keepView(await form(context, kind, projects, projectId!, s.timeZone)),
    )
  }

  /** Block ids are `name` or `name:projectId`, each holding one `value` field. */
  function valuesOf(state: Record<string, Record<string, Field>>) {
    return Object.fromEntries(
      Object.entries(state).map(([blockId, fields]) => [blockId.split(':')[0]!, fields.value]),
    ) as Record<string, Field | undefined>
  }

  type Outcome =
    { error: [block: string, message: string] } | { done: string; context: KeepContext }

  async function keep(api: SlackApi, organizationId: string, payload: Payload): Promise<Outcome> {
    const view = payload.view!
    const s = await scopeFor(api, organizationId, payload.user.id)
    if (!s) return { error: ['project', NO_ACCOUNT] }
    const values = valuesOf(view.state.values)
    const projectId = values.project?.selected_option?.value ?? ''
    const kind = SLACK_KEEP_KINDS.find((k) => k === values.kind?.selected_option?.value)
    if (!kind || !UUID.test(projectId)) return { error: ['project', NOT_ALLOWED] }
    // The same door as the application: organization, visibility, then the right to write.
    const loaded = await loadProject(db, s, projectId).catch(() => null)
    if (!loaded || !canEditTasks(loaded.access) || loaded.project.status === 'closed') {
      return { error: ['project', NOT_ALLOWED] }
    }
    const { project } = loaded
    const context = JSON.parse(view.private_metadata ?? '{}') as KeepContext
    const permalink = slackPermalink(context)
    const source: SlackSource = {
      channelId: context.channelId,
      channelName: context.channelName,
      ts: context.ts,
      permalink,
      authorName: context.authorName,
      text: context.text,
    }
    const link = (path: string) => `<${appUrl}/projets/${project.id}${path}|Ouvrir>`
    const who = escapeSlack(s.name)

    if (kind === 'decision') {
      const body = (values.decision?.value ?? '').trim().slice(0, DECISION_MAX)
      if (!body) return { error: ['decision', 'Écrivez la décision.'] }
      await db.insert(schema.meetingDecision).values({
        organizationId,
        projectId: project.id,
        position: 0,
        body,
        source,
        authorId: s.userId,
      })
      publish(organizationId, { type: 'meeting.changed', projectId: project.id })
      return {
        context,
        done: `*Décision ajoutée* au projet ${escapeSlack(project.name)} par ${who}. ${link('/decisions')}`,
      }
    }

    if (kind === 'proof') {
      const block = Object.keys(view.state.values).find((id) => id.startsWith('criterion:'))
      const criterionId = values.criterion?.selected_option?.value ?? ''
      if (!block) return { error: ['project', 'Ce projet n’a aucun critère à prouver.'] }
      const criterion = (await criteriaOf(project.id)).find((c) => c.id === criterionId)
      if (!criterion) return { error: [block, 'Ce critère ne peut plus être prouvé.'] }
      const check = !!values.check?.selected_options?.length
      await db
        .update(schema.phaseCriterion)
        .set({
          evidenceUrl: permalink,
          evidenceTitle: truncate(
            `Message de ${context.authorName ?? 'Slack'} dans #${context.channelName}`,
            EVIDENCE_TITLE_MAX,
          ),
          evidenceFileId: null,
          ...(check && {
            status: 'checked' as const,
            checkedByTasks: false,
            waivedReason: null,
            resolvedBy: s.userId,
            resolvedAt: new Date(),
          }),
        })
        .where(eq(schema.phaseCriterion.id, criterion.id))
      publish(organizationId, { type: 'project.changed', projectId: project.id })
      return {
        context,
        done: `*Preuve ajoutée* à « ${escapeSlack(criterion.label)} »${check ? ', critère coché' : ''}, par ${who}. ${link('')}`,
      }
    }

    if (kind === 'agenda') {
      const block = Object.keys(view.state.values).find((id) => id.startsWith('meeting:'))
      if (!block) return { error: ['project', 'Ce projet n’a aucune réunion à venir.'] }
      const point = (values.point?.value ?? '').trim().slice(0, AGENDA_ITEM_MAX)
      if (!point) return { error: ['point', 'Écrivez le point à traiter.'] }
      const meeting = (await meetingsOf(project.id)).find(
        (m) => m.id === values.meeting?.selected_option?.value,
      )
      if (!meeting || !canEditMeeting(loaded.access, meeting, s.userId)) {
        return { error: [block, 'Cette réunion ne prend plus de point.'] }
      }
      const items = await db
        .select({ position: schema.meetingAgendaItem.position })
        .from(schema.meetingAgendaItem)
        .where(eq(schema.meetingAgendaItem.meetingId, meeting.id))
      if (items.length >= MAX_MEETING_ITEMS) {
        return { error: [block, 'L’ordre du jour de cette réunion est complet.'] }
      }
      await db.insert(schema.meetingAgendaItem).values({
        organizationId,
        projectId: project.id,
        meetingId: meeting.id,
        position: Math.max(-1, ...items.map((item) => item.position)) + 1,
        title: point,
        source,
      })
      publish(organizationId, {
        type: 'meeting.changed',
        projectId: project.id,
        meetingId: meeting.id,
      })
      return {
        context,
        done: `*Point ajouté à l’ordre du jour* de « ${escapeSlack(meeting.title)} » par ${who}. ${link(`/comptes-rendus?reunion=${meeting.id}`)}`,
      }
    }

    const title = (values.title?.value ?? '').trim().slice(0, TASK_TITLE_MAX)
    if (!title) return { error: ['title', 'Donnez un titre à la tâche.'] }
    const assigneeId = values.assignee?.selected_option?.value ?? null
    const assignee = (await peopleOf(project.id)).find((p) => p.id === assigneeId)
    const dueDate = values.due?.selected_date ?? null
    const task = await db.transaction(async (tx) => {
      const [phase] = await tx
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
      const [row] = await insertTasks(tx, project, [
        {
          title,
          description: `« ${context.text} »\n\n${context.authorName ? `${context.authorName}, ` : ''}dans #${context.channelName} : ${permalink}`,
          status: 'todo',
          priority: 'none',
          assigneeId: assignee?.id ?? null,
          dueDate: dueDate && isIsoDate(dueDate) ? dueDate : null,
          phaseId: phase?.id ?? null,
          labels: [],
          rank: (last ?? 0) + 1,
          createdBy: s.userId,
        },
      ])
      if (!row) throw new Error('task insert returned nothing')
      await tx.insert(schema.taskEvent).values({
        organizationId,
        projectId: project.id,
        taskId: row.id,
        actorId: s.userId,
        kind: 'created',
      })
      return row
    })
    publish(organizationId, { type: 'project.changed', projectId: project.id })
    const key = taskKey(project.code, task.number)
    return {
      context,
      done: `*${key}* créée${assignee ? ` pour ${escapeSlack(assignee.name)}` : ''} par ${who}. ${link(`/taches?tache=${key}`)}`,
    }
  }

  return async function handle(organizationId: string, { body, ack }: SlackInteraction) {
    const payload = body as unknown as Payload
    const api = await createSlackApi(db, { gateway, serverSecret }, organizationId)
    if (!api) return ack()

    if (payload.type === 'view_submission' && payload.view?.callback_id === KEEP_VIEW) {
      const outcome = await keep(api, organizationId, payload)
      if ('error' in outcome) {
        const [block, message] = outcome.error
        return ack({ response_action: 'errors', errors: { [block]: message } })
      }
      await ack()
      // In the thread, so everyone sees what was kept; in a private channel Solen is not in,
      // only the person can be told.
      const { context, done } = outcome
      await api
        .reply(context.channelId, context.threadTs, done)
        .catch(() => gateway.ephemeral(context.responseUrl, done))
        .catch((error: unknown) => {
          console.error('slack reply not sent', (error as Error).message)
        })
      return
    }

    await ack()
    if (payload.type === 'message_action' && payload.callback_id === SLACK_SHORTCUT) {
      await open(api, organizationId, payload)
    } else if (payload.type === 'block_actions' && payload.view?.callback_id === KEEP_VIEW) {
      await change(api, organizationId, payload)
    }
  }
}
