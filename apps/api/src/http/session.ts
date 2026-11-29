import { isOrgRole, type OrgRole } from '@repo/core'
import { schema, type Database } from '@repo/db'
import { fromNodeHeaders } from 'better-auth/node'
import { and, eq } from 'drizzle-orm'
import type { RequestHandler } from 'express'
import type { Auth } from '../auth/auth'
import { twoFactorSetupRequired } from '../auth/membership'
import { HttpError } from './errors'

export type Session = NonNullable<Awaited<ReturnType<Auth['api']['getSession']>>>

interface Deps {
  auth: Auth
  db: Database
}

/**
 * Rejects the request with 401 unless it carries a valid session, and with 403
 * `two_factor_setup_required` while the user owes the two-factor setup their
 * organization requires, except on `pendingTwoFactorPaths` (what that setup needs).
 *
 * Mounted once in app.ts in front of every non-public route (deny by default).
 */
export function requireSession(
  { auth, db }: Deps,
  { pendingTwoFactorPaths = [] }: { pendingTwoFactorPaths?: string[] } = {},
): RequestHandler {
  return async (req, res, next) => {
    const allowPendingTwoFactor = pendingTwoFactorPaths.includes(req.path)
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
    if (!session) throw new HttpError(401, 'unauthenticated')
    const pending = await twoFactorSetupRequired(
      db,
      session.user,
      session.session.activeOrganizationId,
    )
    if (pending && !allowPendingTwoFactor) throw new HttpError(403, 'two_factor_setup_required')
    res.locals.session = session
    res.locals.twoFactorSetupRequired = pending
    next()
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Refuses a change (POST, PATCH, PUT, DELETE) that a browser sends from another
 * origin: its Origin header, or Sec-Fetch-Site, says where it comes from. A
 * request without either is not from a browser page, so carries no visitor's cookies.
 */
export function sameOrigin(appUrl: string): RequestHandler {
  const allowed = new URL(appUrl).origin
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next()
    const origin = req.get('origin')
    const site = req.get('sec-fetch-site')
    if ((origin && origin !== allowed) || site === 'cross-site') {
      throw new HttpError(403, 'bad_origin')
    }
    next()
  }
}

export function sessionOf(res: { locals: Record<string, unknown> }): Session {
  return res.locals.session as Session
}

/** The user's role in the session's active organization, or 403. */
export async function activeRole(db: Database, session: Session) {
  const organizationId = session.session.activeOrganizationId
  if (!organizationId) throw new HttpError(403, 'no_organization')
  const [membership] = await db
    .select({ role: schema.member.role })
    .from(schema.member)
    .where(
      and(
        eq(schema.member.organizationId, organizationId),
        eq(schema.member.userId, session.user.id),
      ),
    )
    .limit(1)
  if (!membership || !isOrgRole(membership.role)) throw new HttpError(403, 'no_organization')
  return { organizationId, role: membership.role as OrgRole }
}
