import { boolean, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { organization } from './auth'

/**
 * Business settings of an organization, set by its admins (@repo/core
 * ValidationSettings). Apart from Better Auth's `organization` table, which is
 * generated. A missing row means the defaults.
 */
export const organizationSettings = pgTable('organization_settings', {
  organizationId: text('organization_id')
    .primaryKey()
    .references(() => organization.id, { onDelete: 'cascade' }),
  /** The direction approves each project launch. */
  launchApproval: boolean('launch_approval').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
})
