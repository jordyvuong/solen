import type { TaskPriority, TaskStatus } from '@repo/core'
import { sql } from 'drizzle-orm'
import {
  boolean,
  date,
  doublePrecision,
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
import { gate, phaseCriterion } from './gates'
import { projectFile, projectFolder } from './files'
import { project, projectPhase } from './projects'

// Tasks (docs/adr/0005-taches.md). Every table carries organization_id and
// project_id: purging a project removes everything.

const owners = {
  organizationId: text('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => project.id, { onDelete: 'cascade' }),
}

/** A task of a project, numbered from the project's code (RSW-12). */
export const task = pgTable(
  'task',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...owners,
    /** Unique in the project, never reused (project.task_counter). */
    number: integer('number').notNull(),
    /** Its phase; null for a task across phases. */
    phaseId: uuid('phase_id').references(() => projectPhase.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    description: text('description'),
    /** One of TASK_STATUSES (@repo/core). */
    status: text('status').$type<TaskStatus>().notNull().default('todo'),
    priority: text('priority').$type<TaskPriority>().notNull().default('none'),
    assigneeId: text('assignee_id').references(() => user.id, { onDelete: 'set null' }),
    dueDate: date('due_date'),
    labels: text('labels')
      .array()
      .notNull()
      .default(sql`'{}'`),
    /** Place in its column (rankBetween, @repo/core). */
    rank: doublePrecision('rank').notNull().default(0),
    /** The exit criterion it proves: done tasks check it (criterionFromTasks). */
    criterionId: uuid('criterion_id').references(() => phaseCriterion.id, { onDelete: 'set null' }),
    /** The validation whose reservation it lifts, if any. */
    sourceGateId: uuid('source_gate_id').references(() => gate.id, { onDelete: 'set null' }),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    /** In the trash: hidden, restorable for TRASH_RETENTION_DAYS, then purged. */
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedBy: text('deleted_by').references(() => user.id, { onDelete: 'set null' }),
    /** Its folder under "Tâches", where files dropped in the task go; made when first needed. */
    folderId: uuid('folder_id').references(() => projectFolder.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('task_project_id_number_idx').on(table.projectId, table.number),
    index('task_assignee_id_idx').on(table.assigneeId),
    index('task_criterion_id_idx').on(table.criterionId),
  ],
)

/** A sub-task: a line to check inside a task ("Sous-tâches 2 sur 3"). */
export const taskChecklistItem = pgTable(
  'task_checklist_item',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...owners,
    taskId: uuid('task_id')
      .notNull()
      .references(() => task.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    label: text('label').notNull(),
    done: boolean('done').notNull().default(false),
    doneBy: text('done_by').references(() => user.id, { onDelete: 'set null' }),
    doneAt: timestamp('done_at', { withTimezone: true }),
  },
  (table) => [index('task_checklist_item_task_id_idx').on(table.taskId, table.position)],
)

/** "task waits on blockedBy": both in the same project, never in a loop (wouldCycle). */
export const taskDependency = pgTable(
  'task_dependency',
  {
    ...owners,
    taskId: uuid('task_id')
      .notNull()
      .references(() => task.id, { onDelete: 'cascade' }),
    blockedById: uuid('blocked_by_id')
      .notNull()
      .references(() => task.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.taskId, table.blockedById] })],
)

export const taskComment = pgTable(
  'task_comment',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...owners,
    taskId: uuid('task_id')
      .notNull()
      .references(() => task.id, { onDelete: 'cascade' }),
    authorId: text('author_id').references(() => user.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    /** The people the text names with `@`, found by the server. */
    mentions: jsonb('mentions').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    editedAt: timestamp('edited_at', { withTimezone: true }),
  },
  (table) => [index('task_comment_task_id_idx').on(table.taskId, table.createdAt)],
)

/**
 * What happened to a task ("Léa Martin a déplacé la tâche en En cours"): its
 * activity, shown with the comments. Not the audit log (only the deletion is).
 */
export const taskEvent = pgTable(
  'task_event',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...owners,
    taskId: uuid('task_id')
      .notNull()
      .references(() => task.id, { onDelete: 'cascade' }),
    actorId: text('actor_id').references(() => user.id, { onDelete: 'set null' }),
    /** created, status, assignee, phase, due_date, priority, title, criterion… */
    kind: text('kind').notNull(),
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('task_event_task_id_idx').on(table.taskId, table.createdAt)],
)

/** A project file linked to a task: dropped in it, or picked among the project's files. */
export const taskFile = pgTable(
  'task_file',
  {
    ...owners,
    taskId: uuid('task_id')
      .notNull()
      .references(() => task.id, { onDelete: 'cascade' }),
    fileId: uuid('file_id')
      .notNull()
      .references(() => projectFile.id, { onDelete: 'cascade' }),
    addedBy: text('added_by').references(() => user.id, { onDelete: 'set null' }),
    addedAt: timestamp('added_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.taskId, table.fileId] }),
    index('task_file_file_id_idx').on(table.fileId),
  ],
)
