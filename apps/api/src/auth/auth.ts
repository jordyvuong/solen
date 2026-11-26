import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@repo/core'
import type { Database } from '@repo/db'
import { schema } from '@repo/db'
import type { EmailJob } from '@repo/queue'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { organization } from 'better-auth/plugins'
import { and, asc, eq } from 'drizzle-orm'
import type { Redis } from 'ioredis'
import { ac, orgRoles } from './permissions'
import { PROVISIONING_METHOD, provisioning } from './provisioning'
import { redisStorage } from './redis-storage'

export interface AuthDeps {
  db: Database
  redis: Redis
  /** Public URL of the app (the web and the API share the same origin). */
  appUrl: string
  secret: string
  enqueueEmail: (job: EmailJob) => Promise<void>
  /** Disabled in tests only (AUTH_RATE_LIMIT=false). */
  rateLimit?: boolean
}

export const INVITATION_TTL_SECONDS = 7 * 24 * 60 * 60

export function createAuth({
  db,
  redis,
  appUrl,
  secret,
  enqueueEmail,
  rateLimit = true,
}: AuthDeps) {
  return betterAuth({
    appName: 'Ariane',
    baseURL: appUrl,
    basePath: '/api/auth',
    secret,
    trustedOrigins: [appUrl],
    database: drizzleAdapter(db, { provider: 'pg', schema: schema.authTables }),
    secondaryStorage: redisStorage(redis),
    session: {
      // Sessions stay in Postgres too: a Redis restart must not sign everyone out.
      storeSessionInDatabase: true,
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    rateLimit: { enabled: rateLimit, storage: 'secondary-storage' },
    user: {
      validateUserInfo: ({ source }) => {
        if (source.action === 'create-user' && source.method !== PROVISIONING_METHOD) {
          return {
            error: 'signup_closed',
            errorDescription: 'Accounts are created by invitation only.',
          }
        }
      },
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        // Not awaited by Better Auth's timing-safe flow; the worker delivers it.
        await enqueueEmail({
          template: 'reset-password',
          to: user.email,
          data: { name: user.name, url },
        })
      },
    },
    emailVerification: {
      sendOnSignIn: true,
      sendVerificationEmail: async ({ user, url }) => {
        await enqueueEmail({
          template: 'verify-email',
          to: user.email,
          data: { name: user.name, url },
        })
      },
    },
    databaseHooks: {
      session: {
        create: {
          // Open the session on the user's first organization (usually the only one).
          before: async (session) => {
            const [membership] = await db
              .select({ organizationId: schema.member.organizationId })
              .from(schema.member)
              .where(eq(schema.member.userId, session.userId))
              .orderBy(asc(schema.member.createdAt))
              .limit(1)
            return {
              data: { ...session, activeOrganizationId: membership?.organizationId ?? null },
            }
          },
        },
      },
    },
    plugins: [
      provisioning(),
      organization({
        ac,
        roles: orgRoles,
        creatorRole: 'admin',
        // Organizations are created by the first-run setup (or an operator), not by users.
        allowUserToCreateOrganization: false,
        invitationExpiresIn: INVITATION_TTL_SECONDS,
        cancelPendingInvitationsOnReInvite: true,
        sendInvitationEmail: async ({ id, email, organization, inviter }) => {
          await enqueueEmail({
            template: 'invitation',
            to: email,
            data: {
              organizationName: organization.name,
              inviterName: inviter.user.name,
              url: `${appUrl}/invitation/${id}`,
            },
          })
        },
      }),
    ],
  })
}

export type Auth = ReturnType<typeof createAuth>

/** A pending, unexpired invitation for this email, if any. */
export async function findPendingInvitation(db: Database, invitationId: string) {
  const [row] = await db
    .select({
      id: schema.invitation.id,
      email: schema.invitation.email,
      role: schema.invitation.role,
      expiresAt: schema.invitation.expiresAt,
      organizationId: schema.invitation.organizationId,
      organizationName: schema.organization.name,
      inviterName: schema.user.name,
    })
    .from(schema.invitation)
    .innerJoin(schema.organization, eq(schema.organization.id, schema.invitation.organizationId))
    .innerJoin(schema.user, eq(schema.user.id, schema.invitation.inviterId))
    .where(and(eq(schema.invitation.id, invitationId), eq(schema.invitation.status, 'pending')))
    .limit(1)
  if (!row || row.expiresAt.getTime() < Date.now()) return null
  return row
}
