import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@repo/core'
import type { Database } from '@repo/db'
import { schema } from '@repo/db'
import type { EmailJob } from '@repo/queue'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { genericOAuth, magicLink, organization, twoFactor } from 'better-auth/plugins'
import { and, eq, sql } from 'drizzle-orm'
import type { Redis } from 'ioredis'
import { bestEffort, type AuditLogger } from '../audit'
import { auditTrail, requestInfo } from './audit-trail'
import { canJoinWithProvider, firstMembership, joinOnFirstSignIn } from './membership'
import { ac, orgRoles } from './permissions'
import { trustedEmailProviders, type SsoConfig } from './providers'
import { PROVISIONING_METHOD, provisioning } from './provisioning'
import { redisStorage } from './redis-storage'

export interface AuthDeps {
  db: Database
  redis: Redis
  /** Public URL of the app (the web and the API share the same origin). */
  appUrl: string
  secret: string
  enqueueEmail: (job: EmailJob) => Promise<void>
  audit: AuditLogger
  /** Google, Microsoft and OpenID Connect providers; all optional. */
  sso?: SsoConfig
  /** Disabled in tests only (AUTH_RATE_LIMIT=false). */
  rateLimit?: boolean
  /**
   * Replaces scrypt, in tests only: it is slow on purpose, and each test signs in a
   * dozen people. Better Auth's own default otherwise.
   */
  passwordHasher?: {
    hash: (password: string) => Promise<string>
    verify: (data: { hash: string; password: string }) => Promise<boolean>
  }
}

export const INVITATION_TTL_SECONDS = 7 * 24 * 60 * 60
export const MAGIC_LINK_TTL_SECONDS = 15 * 60

/** Reasons a provider sign-in is refused; the web shows a message for each. */
export type ProviderRejection = 'not_invited' | 'email_not_verified'

export function createAuth({
  db,
  redis,
  appUrl,
  secret,
  enqueueEmail,
  audit: writeAudit,
  sso = {},
  rateLimit = true,
  passwordHasher,
}: AuthDeps) {
  const audit = bestEffort(writeAudit)
  const trustedProviders = trustedEmailProviders(sso)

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
    socialProviders: {
      ...(sso.google && {
        google: { ...sso.google, prompt: 'select_account' as const },
      }),
      ...(sso.microsoft && {
        microsoft: { ...sso.microsoft, prompt: 'select_account' as const },
      }),
    },
    account: {
      // An existing account is linked to a provider only when the provider vouches
      // for the address (see trustedEmailProviders).
      accountLinking: { enabled: true, trustedProviders },
    },
    user: {
      validateUserInfo: async ({ user, source }, ctx) => {
        if (source.action !== 'create-user' || source.method === PROVISIONING_METHOD) return
        if (source.method !== 'oauth') {
          return {
            error: 'signup_closed',
            errorDescription: 'Accounts are created by invitation only.',
          }
        }
        // First sign-in with a provider: allowed for invited addresses and allowed domains.
        const providerId = source.oauth?.providerId ?? 'oauth'
        const email = typeof user.email === 'string' ? user.email.toLowerCase() : ''
        const verified =
          user.emailVerified === true || (trustedProviders as string[]).includes(providerId)
        let reason: ProviderRejection | null = null
        if (!email || !verified) reason = 'email_not_verified'
        else if (!(await canJoinWithProvider(db, email))) reason = 'not_invited'
        if (!reason) return
        await audit({
          action: 'auth.sign_in_rejected',
          actorEmail: email || null,
          metadata: { method: providerId, reason },
          ...requestInfo(ctx),
        })
        return { error: reason, errorDescription: 'This address cannot join Ariane.' }
      },
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      revokeSessionsOnPasswordReset: true,
      ...(passwordHasher && { password: passwordHasher }),
      sendResetPassword: async ({ user, url }) => {
        // Not awaited by Better Auth's timing-safe flow; the worker delivers it.
        await enqueueEmail({
          template: 'reset-password',
          to: user.email,
          data: { name: user.name, url },
        })
      },
      onPasswordReset: async ({ user }, request) => {
        await audit({
          action: 'auth.password_reset',
          actorId: user.id,
          actorEmail: user.email,
          userAgent: request?.headers.get('user-agent') ?? null,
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
          before: async (session, ctx) => {
            const [user] = await db
              .select({
                email: schema.user.email,
                twoFactorEnabled: schema.user.twoFactorEnabled,
              })
              .from(schema.user)
              .where(eq(schema.user.id, session.userId))
              .limit(1)
            // A link must not bypass the second factor (enabled after the link was sent).
            if (ctx?.path === '/magic-link/verify' && user?.twoFactorEnabled) {
              throw ctx.redirect(`${appUrl}/connexion?error=two_factor_required`)
            }
            let membership = await firstMembership(db, session.userId)
            if (!membership && user) {
              await joinOnFirstSignIn(db, { id: session.userId, email: user.email }, audit)
              membership = await firstMembership(db, session.userId)
            }
            return {
              data: { ...session, activeOrganizationId: membership?.organizationId ?? null },
            }
          },
        },
      },
      user: {
        update: {
          after: async (user, ctx) => {
            // Better Auth flips this flag when a TOTP code confirms enrollment, and on disable.
            const action =
              ctx?.path === '/two-factor/verify-totp' && user.twoFactorEnabled
                ? 'auth.two_factor_enabled'
                : ctx?.path === '/two-factor/disable'
                  ? 'auth.two_factor_disabled'
                  : null
            if (!action) return
            const membership = await firstMembership(db, user.id)
            await audit({
              action,
              organizationId: membership?.organizationId ?? null,
              actorId: user.id,
              actorEmail: user.email,
              ...requestInfo(ctx),
            })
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
        schema: {
          organization: {
            additionalFields: {
              /** Members with a password must set up two-factor authentication. */
              requireTwoFactor: {
                type: 'boolean',
                required: false,
                defaultValue: false,
                input: false,
              },
              /** Domains whose addresses may join through a provider without an invitation. */
              allowedEmailDomains: {
                type: 'string[]',
                required: false,
                defaultValue: [],
                input: false,
              },
            },
          },
        },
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
        organizationHooks: {
          afterCreateInvitation: async ({ invitation, inviter, organization }) => {
            await audit({
              action: 'member.invited',
              organizationId: organization.id,
              actorId: inviter.id,
              actorEmail: inviter.email,
              targetType: 'invitation',
              targetId: invitation.id,
              metadata: { email: invitation.email, role: invitation.role },
            })
          },
          afterAcceptInvitation: async ({ member, user, organization }) => {
            await audit({
              action: 'member.joined',
              organizationId: organization.id,
              actorId: user.id,
              actorEmail: user.email,
              targetType: 'user',
              targetId: user.id,
              metadata: { via: 'invitation', role: member.role },
            })
          },
          afterAddMember: async ({ member, user, organization }) => {
            await audit({
              action: 'member.joined',
              organizationId: organization.id,
              actorId: user.id,
              actorEmail: user.email,
              targetType: 'user',
              targetId: user.id,
              metadata: { via: 'added', role: member.role },
            })
          },
          afterRemoveMember: async ({ member, user, organization }) => {
            await audit({
              action: 'member.removed',
              organizationId: organization.id,
              targetType: 'user',
              targetId: user.id,
              metadata: { email: user.email, role: member.role },
            })
          },
          afterUpdateMemberRole: async ({ member, previousRole, user, organization }) => {
            await audit({
              action: 'member.role_changed',
              organizationId: organization.id,
              targetType: 'user',
              targetId: user.id,
              metadata: { email: user.email, from: previousRole, to: member.role },
            })
          },
        },
      }),
      twoFactor({
        issuer: 'Ariane',
        backupCodeOptions: { amount: 10, storeBackupCodes: 'encrypted' },
      }),
      magicLink({
        // Only for existing accounts: sign-up stays closed.
        disableSignUp: true,
        expiresIn: MAGIC_LINK_TTL_SECONDS,
        storeToken: 'hashed',
        sendMagicLink: async ({ email, url }) => {
          const [user] = await db
            .select({ name: schema.user.name, twoFactorEnabled: schema.user.twoFactorEnabled })
            .from(schema.user)
            .where(eq(sql`lower(${schema.user.email})`, email.toLowerCase()))
            .limit(1)
          // Unknown address: answer as if sent, so the form does not reveal who has an account.
          if (!user) return
          await enqueueEmail(
            user.twoFactorEnabled
              ? {
                  template: 'magic-link-unavailable',
                  to: email,
                  data: { name: user.name, url: `${appUrl}/connexion` },
                }
              : { template: 'magic-link', to: email, data: { name: user.name, url } },
          )
        },
      }),
      genericOAuth({
        config: sso.oidc
          ? [
              {
                providerId: 'oidc',
                clientId: sso.oidc.clientId,
                clientSecret: sso.oidc.clientSecret,
                discoveryUrl: sso.oidc.discoveryUrl,
                scopes: ['openid', 'email', 'profile'],
                pkce: true,
              },
            ]
          : [],
      }),
      // Last: its hooks see the outcome of the two-factor plugin's.
      auditTrail({ db, audit }),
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
