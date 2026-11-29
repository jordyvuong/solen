import type { AvatarType } from '@repo/core'
import { customType, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { user } from './auth'

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
})

/**
 * A user's profile photo: AVATAR_SIZE px, at most AVATAR_MAX_BYTES (@repo/core).
 * Small enough for the database; `user.image` points to its URL.
 */
export const userAvatar = pgTable('user_avatar', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  content: bytea('content').notNull(),
  /** Read from the file's first bytes (sniffAvatarType). */
  contentType: text('content_type').$type<AvatarType>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})
