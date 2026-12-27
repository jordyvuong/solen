import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { organization, user } from './auth'
import { gate } from './gates'
import { project } from './projects'

// The Slack connector (docs/adr/0010-connecteur-slack.md).

/** The copy of a message kept in Solen: what stays if it is edited or deleted in Slack. */
export interface SlackSource {
  channelId: string
  channelName: string
  ts: string
  permalink: string
  authorName: string | null
  text: string
}

/** The organization's own Slack app: one workspace per organization. */
export const slackConnection = pgTable('slack_connection', {
  organizationId: text('organization_id')
    .primaryKey()
    .references(() => organization.id, { onDelete: 'cascade' }),
  teamId: text('team_id').notNull(),
  teamName: text('team_name').notNull(),
  /** Encrypted (`encryptSecret`): never sent to the browser, never logged. */
  botToken: text('bot_token').notNull(),
  appToken: text('app_token').notNull(),
  connectedBy: text('connected_by').references(() => user.id, { onDelete: 'set null' }),
  connectedAt: timestamp('connected_at', { withTimezone: true }).defaultNow().notNull(),
  /** Slack's code for the last announcement refused, cleared by the next one sent. */
  lastError: text('last_error'),
  lastErrorAt: timestamp('last_error_at', { withTimezone: true }),
})

/** The channel of a project: it proposes the project when a message is kept. */
export const slackChannel = pgTable('slack_channel', {
  projectId: uuid('project_id')
    .primaryKey()
    .references(() => project.id, { onDelete: 'cascade' }),
  organizationId: text('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  channelId: text('channel_id').notNull(),
  channelName: text('channel_name').notNull(),
})

/** The message announcing a validation request, updated as it is answered. */
export const slackGateMessage = pgTable('slack_gate_message', {
  gateId: uuid('gate_id')
    .primaryKey()
    .references(() => gate.id, { onDelete: 'cascade' }),
  organizationId: text('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  channelId: text('channel_id').notNull(),
  ts: text('ts').notNull(),
})
