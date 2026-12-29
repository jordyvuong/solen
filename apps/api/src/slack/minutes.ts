import { schema, type Database } from '@repo/db'
import { and, desc, eq, isNull, ne, sql } from 'drizzle-orm'

// Where the minutes of a meeting go in Slack (docs/adr/0010-connecteur-slack.md, points 14-16).

interface Meeting {
  id: string
  projectId: string
  seriesId: string | null
}

export interface MinutesChannel {
  id: string
  name: string
}

export type PublicationState = 'pending' | 'published' | 'failed'

/** Null when the organization has not connected Slack. */
export async function minutesSlack(db: Database, organizationId: string, meeting: Meeting) {
  const sent = schema.slackMinutesMessage
  const [[connection], [own], [linked], [previous]] = await Promise.all([
    db
      .select({ teamName: schema.slackConnection.teamName })
      .from(schema.slackConnection)
      .where(eq(schema.slackConnection.organizationId, organizationId)),
    db.select().from(sent).where(eq(sent.meetingId, meeting.id)),
    db
      .select({ id: schema.slackChannel.channelId, name: schema.slackChannel.channelName })
      .from(schema.slackChannel)
      .where(eq(schema.slackChannel.projectId, meeting.projectId)),
    meeting.seriesId
      ? db
          .select({ id: sent.channelId, name: sent.channelName, other: sent.otherChannel })
          .from(sent)
          .innerJoin(schema.meeting, eq(schema.meeting.id, sent.meetingId))
          .where(
            and(
              eq(schema.meeting.seriesId, meeting.seriesId),
              ne(schema.meeting.id, meeting.id),
              isNull(schema.meeting.deletedAt),
            ),
          )
          .orderBy(desc(sent.requestedAt))
          .limit(1)
      : [],
  ])
  if (!connection) return null

  // Where it already is, or was meant to be; else the other channel the series last chose;
  // else the project's.
  const kept =
    own && (own.ts || own.otherChannel) ? { id: own.channelId, name: own.channelName } : null
  const inherited = previous?.other ? { id: previous.id, name: previous.name } : null
  const publication: { channelName: string; state: PublicationState } | null = own
    ? {
        channelName: own.channelName,
        state: own.error ? 'failed' : own.pending ? 'pending' : 'published',
      }
    : null
  return {
    proposed: kept ?? inherited ?? linked ?? null,
    projectChannelId: linked?.id ?? null,
    publication,
  }
}

/** Writes down what is about to be published: the worker reads the channel from here. */
export async function recordMinutesRequest(
  db: Database,
  {
    organizationId,
    meetingId,
    channel,
    otherChannel,
  }: {
    organizationId: string
    meetingId: string
    channel: MinutesChannel
    otherChannel: boolean
  },
) {
  const sent = schema.slackMinutesMessage
  const values = {
    channelId: channel.id,
    channelName: channel.name,
    otherChannel,
    pending: true,
    error: null,
    requestedAt: new Date(),
  }
  await db
    .insert(sent)
    .values({ organizationId, meetingId, ...values })
    .onConflictDoUpdate({
      target: sent.meetingId,
      // The same channel keeps its message to rewrite; another one gets a new message.
      set: { ...values, ts: sql`case when ${sent.channelId} = ${channel.id} then ${sent.ts} end` },
    })
}

export async function markMinutesNotQueued(db: Database, meetingId: string) {
  await db
    .update(schema.slackMinutesMessage)
    .set({ pending: false, error: 'not_queued' })
    .where(eq(schema.slackMinutesMessage.meetingId, meetingId))
}
