import type { AttendeeStatus, MeetingCadence, MeetingStatus } from '@repo/core'
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { organization, user } from './auth'
import { document } from './documents'
import { project } from './projects'
import type { SlackSource } from './slack'
import { task } from './tasks'

// Meeting minutes (docs/adr/0009-comptes-rendus.md). The notes are a `minutes` document
// (live editor); the agenda, decisions and actions are rows, so they can be counted,
// carried over and linked to tasks.

const owners = {
  organizationId: text('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => project.id, { onDelete: 'cascade' }),
}

const meetingId = () =>
  uuid('meeting_id')
    .notNull()
    .references(() => meeting.id, { onDelete: 'cascade' })

/**
 * Meetings that come back (a weekly point). The hour, the length, the place and the people
 * of the next one are those of the last: only the rhythm is kept here.
 */
export const meetingSeries = pgTable('meeting_series', {
  id: uuid('id').primaryKey().defaultRandom(),
  ...owners,
  cadence: text('cadence').$type<MeetingCadence>().notNull(),
  createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

export const meeting = pgTable(
  'meeting',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...owners,
    /** Its notes. Deleting the document deletes the meeting. */
    documentId: uuid('document_id')
      .notNull()
      .references(() => document.id, { onDelete: 'cascade' }),
    /** The series it belongs to, if it comes back. */
    seriesId: uuid('series_id').references(() => meetingSeries.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    /** A room, or the link of a call. */
    location: text('location'),
    status: text('status').$type<MeetingStatus>().notNull().default('planned'),
    /** When someone pressed Start: the real hour, early or late. */
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    finishedBy: text('finished_by').references(() => user.id, { onDelete: 'set null' }),
    /** When the minutes went out by e-mail: they go out once (ADR 0009, point 8). */
    minutesSentAt: timestamp('minutes_sent_at', { withTimezone: true }),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    /** In the trash: hidden everywhere, restorable for 30 days. */
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedBy: text('deleted_by').references(() => user.id, { onDelete: 'set null' }),
  },
  (table) => [
    uniqueIndex('meeting_document_id_idx').on(table.documentId),
    index('meeting_project_id_idx').on(table.projectId, table.startsAt),
    index('meeting_series_id_idx').on(table.seriesId, table.startsAt),
  ],
)

export const meetingAttendee = pgTable(
  'meeting_attendee',
  {
    ...owners,
    meetingId: meetingId(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    status: text('status').$type<AttendeeStatus>().notNull().default('invited'),
  },
  (table) => [primaryKey({ columns: [table.meetingId, table.userId] })],
)

export const meetingAgendaItem = pgTable(
  'meeting_agenda_item',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...owners,
    meetingId: meetingId(),
    position: integer('position').notNull(),
    title: text('title').notNull(),
    presenterId: text('presenter_id').references(() => user.id, { onDelete: 'set null' }),
    done: boolean('done').notNull().default(false),
    /** The Slack message it was kept from (ADR 0010, point 16). */
    source: jsonb('source').$type<SlackSource>(),
  },
  (table) => [index('meeting_agenda_item_meeting_id_idx').on(table.meetingId, table.position)],
)

export const meetingDecision = pgTable(
  'meeting_decision',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...owners,
    /** None for a decision kept from Slack (ADR 0010, point 12): `source` says where. */
    meetingId: uuid('meeting_id').references(() => meeting.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    body: text('body').notNull(),
    /** The block of the notes it is written in; none when typed in the side panel. */
    blockId: text('block_id'),
    source: jsonb('source').$type<SlackSource>(),
    authorId: text('author_id').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('meeting_decision_meeting_id_idx').on(table.meetingId, table.position),
    uniqueIndex('meeting_decision_block_idx').on(table.meetingId, table.blockId),
  ],
)

/**
 * Something to do, said in a meeting. Once a task is created from it, the task is the
 * source: title, assignee, due date and status are read from it.
 */
export const meetingAction = pgTable(
  'meeting_action',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...owners,
    meetingId: meetingId(),
    position: integer('position').notNull(),
    body: text('body').notNull(),
    /** The block of the notes it is written in; none when typed in the side panel. */
    blockId: text('block_id'),
    assigneeId: text('assignee_id').references(() => user.id, { onDelete: 'set null' }),
    dueDate: date('due_date'),
    /** Ticked by hand while no task stands for it. */
    done: boolean('done').notNull().default(false),
    taskId: uuid('task_id').references(() => task.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('meeting_action_meeting_id_idx').on(table.meetingId, table.position),
    index('meeting_action_task_id_idx').on(table.taskId),
    uniqueIndex('meeting_action_block_idx').on(table.meetingId, table.blockId),
  ],
)
