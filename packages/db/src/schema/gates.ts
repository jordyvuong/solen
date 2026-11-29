import type { CriterionStatus, Decision, GateKind, GateStatus } from '@repo/core'
import { sql } from 'drizzle-orm'
import {
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { organization, user } from './auth'
import { project, projectPhase } from './projects'

// Gates and validations (docs/adr/0004-portes-et-validations.md). Every table
// carries organization_id and project_id: purging a project removes everything.

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
}

const owners = {
  organizationId: text('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => project.id, { onDelete: 'cascade' }),
}

/** An exit criterion of a phase: checked with its proof, or waived by an approver. */
export const phaseCriterion = pgTable(
  'phase_criterion',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...owners,
    phaseId: uuid('phase_id')
      .notNull()
      .references(() => projectPhase.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    label: text('label').notNull(),
    /** One of unchecked, checked, waived (@repo/core CriterionStatus). */
    status: text('status').$type<CriterionStatus>().notNull().default('unchecked'),
    /** Link to the proof: a merged pull request, a render, a file. */
    evidenceUrl: text('evidence_url'),
    /** Why an approver waived it. */
    waivedReason: text('waived_reason'),
    /** Who checked or waived it, and when. */
    resolvedBy: text('resolved_by').references(() => user.id, { onDelete: 'set null' }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [index('phase_criterion_phase_id_idx').on(table.phaseId, table.position)],
)

/** A designated approver of a phase: an approver or a project manager of the team. */
export const phaseApprover = pgTable(
  'phase_approver',
  {
    ...owners,
    phaseId: uuid('phase_id')
      .notNull()
      .references(() => projectPhase.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.phaseId, table.userId] })],
)

/** A request to pass a gate: the launch, a phase, or the acceptance of the project. */
export const gate = pgTable(
  'gate',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...owners,
    /** The phase validated; null for the launch and the acceptance. */
    phaseId: uuid('phase_id').references(() => projectPhase.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<GateKind>().notNull(),
    status: text('status').$type<GateStatus>().notNull().default('pending'),
    /** The requester's word to the approvers. */
    message: text('message'),
    requestedBy: text('requested_by').references(() => user.id, { onDelete: 'set null' }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index('gate_project_id_idx').on(table.projectId, table.createdAt),
    // At most one pending request per project: the project moves one gate at a time.
    uniqueIndex('gate_one_pending_per_project_idx')
      .on(table.projectId)
      .where(sql`${table.status} = 'pending'`),
  ],
)

/**
 * One person's decision (cahier des charges, "Validation"): on a gate today, on a
 * purchase request later (`subject_type`). Never updated.
 */
export const validation = pgTable(
  'validation',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...owners,
    /** What is validated: 'gate' (later 'purchase'). */
    subjectType: text('subject_type').notNull(),
    subjectId: uuid('subject_id').notNull(),
    approverId: text('approver_id').references(() => user.id, { onDelete: 'set null' }),
    decision: text('decision').$type<Decision>().notNull(),
    comment: text('comment'),
    reservations: text('reservations')
      .array()
      .notNull()
      .default(sql`'{}'`),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('validation_subject_approver_idx').on(
      table.subjectType,
      table.subjectId,
      table.approverId,
    ),
  ],
)

/**
 * A reservation to lift, born of an "approve with reservations": attached to the
 * next phase (to the project after the last one). Becomes a task once tasks exist.
 */
export const reservation = pgTable(
  'reservation',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...owners,
    phaseId: uuid('phase_id').references(() => projectPhase.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    gateId: uuid('gate_id').references(() => gate.id, { onDelete: 'set null' }),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    liftedAt: timestamp('lifted_at', { withTimezone: true }),
    liftedBy: text('lifted_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('reservation_project_id_idx').on(table.projectId)],
)
