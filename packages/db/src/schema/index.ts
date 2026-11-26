import { account, invitation, member, organization, session, user } from './auth'

export * from './auth'

/** Tables managed by Better Auth, passed to its Drizzle adapter. */
export const authTables = { user, session, account, organization, member, invitation }
