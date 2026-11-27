import type { SignInMethod } from '@repo/core'
import type { Database } from '@repo/db'
import type { BetterAuthPlugin } from 'better-auth'
import {
  APIError,
  createAuthMiddleware,
  getIP,
  getSessionFromCtx,
  isAPIError,
} from 'better-auth/api'
import type { AuditLogger } from '../audit'
import { twoFactorSetupRequired } from './membership'
import { signInMethodOf } from './providers'

interface RequestContext {
  request?: Request | undefined
  headers?: Headers | undefined
  context: { options: Parameters<typeof getIP>[1] }
}

/** Client IP (behind the trusted proxy) and user agent of an auth request. */
export function requestInfo(ctx: RequestContext | null | undefined) {
  if (!ctx) return {}
  const source = ctx.request ?? ctx.headers
  return {
    ipAddress: source ? getIP(source, ctx.context.options) : null,
    userAgent: (ctx.request?.headers ?? ctx.headers)?.get('user-agent') ?? null,
  }
}

const SECOND_FACTOR_PATHS = new Set(['/two-factor/verify-totp', '/two-factor/verify-backup-code'])

function signInMethod(
  path: string,
  params: Record<string, string> | undefined,
): SignInMethod | null {
  if (path === '/sign-in/email') return 'password'
  if (SECOND_FACTOR_PATHS.has(path)) return 'two_factor'
  if (path === '/magic-link/verify') return 'magic_link'
  // Google, Microsoft and the generic OIDC provider share the social callback.
  if (path === '/callback/:id') return signInMethodOf(params?.id ?? '')
  return null
}

/**
 * Writes authentication events to the audit log, and blocks organization changes
 * by members who still owe the two-factor setup their organization requires.
 *
 * Registered after the two-factor plugin, so a password sign-in that still waits
 * for its code has no session here yet and is not logged as a sign-in.
 */
export const auditTrail = ({ db, audit }: { db: Database; audit: AuditLogger }) =>
  ({
    id: 'audit-trail',
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path?.startsWith('/organization/') === true,
          handler: createAuthMiddleware(async (ctx) => {
            if (ctx.request?.method === 'GET') return
            const session = await getSessionFromCtx(ctx)
            if (!session) return
            if (
              await twoFactorSetupRequired(db, session.user, session.session.activeOrganizationId)
            ) {
              throw new APIError('FORBIDDEN', {
                code: 'TWO_FACTOR_SETUP_REQUIRED',
                message: 'Set up two-factor authentication first.',
              })
            }
          }),
        },
      ],
      after: [
        {
          matcher: () => true,
          handler: createAuthMiddleware(async (ctx) => {
            const path = ctx.path ?? ''
            const returned = ctx.context.returned
            const failed = isAPIError(returned) && returned.statusCode >= 400
            const created = ctx.context.newSession
            const info = requestInfo(ctx)

            // Confirming enrollment also goes through verify-totp, with a session already open.
            const enrolling = SECOND_FACTOR_PATHS.has(path) && Boolean(ctx.context.session?.session)

            const method = signInMethod(path, ctx.params as Record<string, string> | undefined)
            if (method && created && !enrolling) {
              await audit({
                action: 'auth.sign_in',
                organizationId: created.session.activeOrganizationId ?? null,
                actorId: created.user.id,
                actorEmail: created.user.email,
                metadata: { method },
                ...info,
              })
              return
            }

            if (path === '/sign-in/email' && failed) {
              const email = (ctx.body as { email?: unknown } | undefined)?.email
              await audit({
                action: 'auth.sign_in_failed',
                actorEmail: typeof email === 'string' ? email : null,
                metadata: { method: 'password', code: returned.body?.code ?? null },
                ...info,
              })
              return
            }

            if (SECOND_FACTOR_PATHS.has(path) && failed && !enrolling) {
              await audit({
                action: 'auth.two_factor_failed',
                metadata: {
                  method: path.endsWith('backup-code') ? 'backup_code' : 'totp',
                  code: returned.body?.code ?? null,
                },
                ...info,
              })
              return
            }

            const session = ctx.context.session
            if (!session || failed) return
            const action =
              path === '/two-factor/generate-backup-codes'
                ? 'auth.backup_codes_regenerated'
                : path === '/change-password'
                  ? 'auth.password_changed'
                  : null
            if (!action) return
            await audit({
              action,
              organizationId: session.session.activeOrganizationId ?? null,
              actorId: session.user.id,
              actorEmail: session.user.email,
              ...info,
            })
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin
