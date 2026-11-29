import type {
  PhaseStatus,
  ProjectIcon,
  ProjectModule,
  ProjectRole,
  ProjectStatus,
} from '@repo/core'
import { sql } from 'drizzle-orm'
import {
  check,
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { organization, user } from './auth'

// Every business table carries organization_id; every query filters on the
// session's active organization (apps/api/src/http/projects.ts).

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
}

/** A project: its details, life-cycle status and optional modules. */
export const project = pgTable(
  'project',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** Prefix of the project's task numbers (LYO-1), unique in the organization (@repo/core isProjectCode). */
    code: text('code').notNull(),
    /** One of PROJECT_ICONS (@repo/core). */
    icon: text('icon').$type<ProjectIcon>().notNull().default('square'),
    /** Index of the pastel cover, below PROJECT_COVER_COUNT (@repo/core). */
    cover: smallint('cover').notNull().default(0),
    /** The built-in template it started from (apps/web/src/lib/project-templates.ts), if any. */
    template: text('template'),
    /** The client the project is for (free text: the client is not an organization, ADR 0001). */
    client: text('client'),
    objective: text('objective'),
    /** One of PROJECT_STATUSES (@repo/core). */
    status: text('status').$type<ProjectStatus>().notNull().default('draft'),
    startDate: date('start_date'),
    endDate: date('end_date'),
    /** Enabled optional modules, from PROJECT_MODULES (@repo/core). */
    modules: text('modules')
      .array()
      .$type<ProjectModule[]>()
      .notNull()
      .default(sql`'{}'`),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    /**
     * Its folder on the file storage ("RSW Refonte du site web"), set by its first
     * file and never changed after: renaming the project moves nothing.
     */
    filesDir: text('files_dir'),
    /** Last task number given (RSW-12): numbers are never reused. */
    taskCounter: integer('task_counter').notNull().default(0),
    /** When the project manager closed it (archived, read-only). */
    closedAt: timestamp('closed_at', { withTimezone: true }),
    /** Put in the trash: hidden everywhere, restorable, deleted for good after TRASH_RETENTION_DAYS. */
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedBy: text('deleted_by').references(() => user.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    index('project_organization_id_idx').on(table.organizationId),
    uniqueIndex('project_organization_id_code_idx').on(table.organizationId, table.code),
    check('project_code_check', sql`${table.code} ~ '^[A-Z][A-Z0-9]{1,5}$'`),
    check(
      'project_dates_check',
      sql`${table.startDate} is null or ${table.endDate} is null or ${table.startDate} <= ${table.endDate}`,
    ),
  ],
)

/** An ordered step of a project, closed later by its gate. */
export const projectPhase = pgTable(
  'project_phase',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => project.id, { onDelete: 'cascade' }),
    /** 0-based order within the project. */
    position: integer('position').notNull(),
    name: text('name').notNull(),
    /** The person responsible for the phase; a member of the project. */
    ownerId: text('owner_id').references(() => user.id, { onDelete: 'set null' }),
    /** One of PHASE_STATUSES (@repo/core). */
    status: text('status').$type<PhaseStatus>().notNull().default('upcoming'),
    startDate: date('start_date'),
    endDate: date('end_date'),
    /** Actual dates, for the closing report: opened, and validated. */
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index('project_phase_project_id_position_idx').on(table.projectId, table.position),
    check(
      'project_phase_dates_check',
      sql`${table.startDate} is null or ${table.endDate} is null or ${table.startDate} <= ${table.endDate}`,
    ),
  ],
)

/** A person on a project, with one project role. Must be a member of the organization. */
export const projectMember = pgTable(
  'project_member',
  {
    projectId: uuid('project_id')
      .notNull()
      .references(() => project.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    /** One of PROJECT_ROLES (@repo/core). */
    role: text('role').$type<ProjectRole>().notNull(),
    addedBy: text('added_by').references(() => user.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.userId] }),
    index('project_member_user_id_idx').on(table.userId),
  ],
)
