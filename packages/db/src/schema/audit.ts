import { index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { organization, user } from './auth'

/**
 * Append-only journal of sensitive actions (sign-ins, security changes, members,
 * later validations, budget and deletions). Rows are never updated.
 *
 * `organization_id` is null for events that happen before an organization is
 * known (a failed sign-in with an unknown address). The actor's email is copied
 * so the entry stays readable after the account is deleted.
 */
export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').references(() => organization.id, {
      onDelete: 'cascade',
    }),
    actorId: text('actor_id').references(() => user.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email'),
    /** One of AUDIT_ACTIONS (@repo/core). */
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('audit_log_organization_id_created_at_idx').on(table.organizationId, table.createdAt),
    index('audit_log_actor_id_idx').on(table.actorId),
  ],
)
