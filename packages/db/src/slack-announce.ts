import {
  decidingApprovers,
  gateSubject,
  slackGateMessage,
  slackMinutesMessage,
  slackStepMessage,
  type SlackMessage,
  type SlackMinutes,
} from '@repo/core'
import { and, asc, eq, isNull } from 'drizzle-orm'
import type { Database } from './index'
import * as schema from './schema/index'
import { decryptSecret } from './secrets'

// The steps of a project told in its Slack channel (docs/adr/0010-connecteur-slack.md):
// run by the worker, reading the state as it is when sending, so a retry is never stale.

export type SlackAnnouncement =
  | { type: 'gate'; organizationId: string; gateId: string }
  | { type: 'phase-started'; organizationId: string; phaseId: string }
  | { type: 'project-closed'; organizationId: string; projectId: string }
  | { type: 'minutes'; organizationId: string; meetingId: string; minutes: SlackMinutes }

export interface SlackPoster {
  /** Returns the message's id (`ts`). */
  post(botToken: string, channelId: string, message: SlackMessage): Promise<string>
  update(botToken: string, channelId: string, ts: string, message: SlackMessage): Promise<void>
}

export interface SlackAnnouncer {
  serverSecret: string
  appUrl: string
  poster: SlackPoster
}

/** Slack's code when it answered, else the error's message. */
const codeOf = (error: unknown) =>
  (error as { data?: { error?: string } }).data?.error ?? (error as Error).message

/** `skipped` when there is nothing to say: no channel, or the subject is gone. */
export async function announceSlack(
  db: Database,
  job: SlackAnnouncement,
  { serverSecret, appUrl, poster }: SlackAnnouncer,
): Promise<'sent' | 'skipped'> {
  const { organizationId } = job
  const [connection] = await db
    .select()
    .from(schema.slackConnection)
    .where(eq(schema.slackConnection.organizationId, organizationId))
  if (!connection) return 'skipped'

  /** The project, if it is still there and has a channel. */
  async function channelOf(projectId: string) {
    const [found] = await db
      .select({ name: schema.project.name, channelId: schema.slackChannel.channelId })
      .from(schema.project)
      .innerJoin(schema.slackChannel, eq(schema.slackChannel.projectId, schema.project.id))
      .where(
        and(
          eq(schema.project.id, projectId),
          eq(schema.project.organizationId, organizationId),
          isNull(schema.project.deletedAt),
        ),
      )
    return found ? { ...found, url: `${appUrl}/projets/${projectId}` } : null
  }

  /** Writes down what Slack refused, for the settings; clears it once something passes. */
  async function deliver(send: (botToken: string) => Promise<void>) {
    const where = eq(schema.slackConnection.organizationId, organizationId)
    try {
      await send(decryptSecret(connection!.botToken, serverSecret, `slack:${organizationId}:bot`))
    } catch (error) {
      await db
        .update(schema.slackConnection)
        .set({ lastError: codeOf(error).slice(0, 200), lastErrorAt: new Date() })
        .where(where)
      throw error
    }
    if (connection!.lastError) {
      await db
        .update(schema.slackConnection)
        .set({ lastError: null, lastErrorAt: null })
        .where(where)
    }
  }

  /** The message `ts` rewritten, or a new one when there is none any more. Returns its id. */
  async function postOrUpdate(
    token: string,
    channelId: string,
    ts: string | null,
    message: SlackMessage,
  ) {
    if (ts) {
      try {
        await poster.update(token, channelId, ts, message)
        return ts
      } catch (error) {
        if (codeOf(error) !== 'message_not_found') throw error
      }
    }
    return poster.post(token, channelId, message)
  }

  if (job.type === 'minutes') {
    // The channel chosen when sending, not the project's: the row says which.
    const [found] = await db
      .select({ sent: schema.slackMinutesMessage })
      .from(schema.slackMinutesMessage)
      .innerJoin(schema.meeting, eq(schema.meeting.id, schema.slackMinutesMessage.meetingId))
      .innerJoin(schema.project, eq(schema.project.id, schema.meeting.projectId))
      .where(
        and(
          eq(schema.slackMinutesMessage.meetingId, job.meetingId),
          eq(schema.slackMinutesMessage.organizationId, organizationId),
          isNull(schema.meeting.deletedAt),
          isNull(schema.project.deletedAt),
        ),
      )
    if (!found) return 'skipped'
    const { channelId, ts } = found.sent
    const message = slackMinutesMessage(job.minutes)
    const note = (values: { ts?: string; pending: boolean; error: string | null }) =>
      db
        .update(schema.slackMinutesMessage)
        .set(values)
        .where(eq(schema.slackMinutesMessage.meetingId, job.meetingId))
    try {
      await deliver(async (token) => {
        const posted = await postOrUpdate(token, channelId, ts, message)
        await note({ ts: posted, pending: false, error: null })
      })
    } catch (error) {
      await note({ pending: false, error: codeOf(error).slice(0, 200) })
      throw error
    }
    return 'sent'
  }

  if (job.type === 'phase-started') {
    const [phase] = await db
      .select()
      .from(schema.projectPhase)
      .where(eq(schema.projectPhase.id, job.phaseId))
    // Already over by the time of a retry: nothing started any more.
    if (!phase || phase.status === 'done' || phase.status === 'upcoming') return 'skipped'
    const project = await channelOf(phase.projectId)
    if (!project) return 'skipped'
    const message = slackStepMessage(`Phase démarrée : ${phase.name}`, project.name, project.url)
    await deliver(async (token) => {
      await poster.post(token, project.channelId, message)
    })
    return 'sent'
  }

  if (job.type === 'project-closed') {
    const project = await channelOf(job.projectId)
    if (!project) return 'skipped'
    const message = slackStepMessage('Projet clôturé', project.name, project.url)
    await deliver(async (token) => {
      await poster.post(token, project.channelId, message)
    })
    return 'sent'
  }

  const [gate] = await db
    .select()
    .from(schema.gate)
    .where(and(eq(schema.gate.id, job.gateId), eq(schema.gate.organizationId, organizationId)))
  if (!gate) return 'skipped'
  const project = await channelOf(gate.projectId)
  if (!project) return 'skipped'
  const [sent] = await db
    .select()
    .from(schema.slackGateMessage)
    .where(eq(schema.slackGateMessage.gateId, gate.id))
  // Withdrawn before it was ever announced: nothing to correct.
  if (!sent && gate.status === 'cancelled') return 'skipped'

  const [phase] = gate.phaseId
    ? await db.select().from(schema.projectPhase).where(eq(schema.projectPhase.id, gate.phaseId))
    : []
  const [team, designated, validations, criteria] = await Promise.all([
    db
      .select({
        userId: schema.projectMember.userId,
        role: schema.projectMember.role,
        name: schema.user.name,
      })
      .from(schema.projectMember)
      .innerJoin(schema.user, eq(schema.user.id, schema.projectMember.userId))
      .where(eq(schema.projectMember.projectId, gate.projectId))
      .orderBy(asc(schema.user.name)),
    gate.phaseId
      ? db
          .select({ userId: schema.phaseApprover.userId })
          .from(schema.phaseApprover)
          .where(eq(schema.phaseApprover.phaseId, gate.phaseId))
      : [],
    db
      .select({ approverId: schema.validation.approverId, name: schema.user.name })
      .from(schema.validation)
      .leftJoin(schema.user, eq(schema.user.id, schema.validation.approverId))
      .where(
        and(eq(schema.validation.subjectType, 'gate'), eq(schema.validation.subjectId, gate.id)),
      )
      .orderBy(asc(schema.validation.createdAt)),
    gate.phaseId
      ? db
          .select({ status: schema.phaseCriterion.status })
          .from(schema.phaseCriterion)
          .where(eq(schema.phaseCriterion.phaseId, gate.phaseId))
      : [],
  ])
  const approverIds = decidingApprovers({
    requestedBy: gate.requestedBy,
    approverIds:
      gate.kind === 'phase'
        ? designated.map((a) => a.userId)
        : gate.kind === 'acceptance'
          ? team.filter((m) => m.role === 'approver').map((m) => m.userId)
          : [],
  })
  const [requester] = gate.requestedBy
    ? await db
        .select({ name: schema.user.name })
        .from(schema.user)
        .where(eq(schema.user.id, gate.requestedBy))
    : []
  const message = slackGateMessage({
    status: gate.status,
    subject: gateSubject(gate.kind, phase ?? null),
    projectName: project.name,
    requesterName: requester?.name ?? null,
    approvers: team
      .filter((m) => approverIds.includes(m.userId))
      .map((m) => ({ name: m.name, answered: validations.some((v) => v.approverId === m.userId) })),
    fallback: gate.kind === 'launch' ? 'la direction' : 'le chef de projet',
    deciderNames: validations.flatMap((v) => (v.name ? [v.name] : [])),
    criteria: gate.phaseId
      ? {
          total: criteria.length,
          checked: criteria.filter((c) => c.status === 'checked').length,
          waived: criteria.filter((c) => c.status === 'waived').length,
        }
      : null,
    url: project.url,
  })

  await deliver(async (token) => {
    // The same message, unless the project changed channel or someone deleted it.
    const previous = sent && sent.channelId === project.channelId ? sent.ts : null
    const ts = await postOrUpdate(token, project.channelId, previous, message)
    if (ts === previous) return
    const values = { channelId: project.channelId, ts }
    await db
      .insert(schema.slackGateMessage)
      .values({ gateId: gate.id, organizationId, ...values })
      .onConflictDoUpdate({ target: schema.slackGateMessage.gateId, set: values })
  })
  return 'sent'
}
