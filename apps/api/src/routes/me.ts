import { isOrgRole } from '@repo/core'
import { schema, type Database } from '@repo/db'
import { asc, eq } from 'drizzle-orm'
import { Router } from 'express'
import type { Auth } from '../auth/auth'
import { requireSession, sessionOf } from '../http/session'

/** The signed-in user, their organizations and their role in the active one. */
export function meRouter({ auth, db }: { auth: Auth; db: Database }) {
  const router = Router()

  router.get('/', requireSession(auth), async (_req, res) => {
    const { user, session } = sessionOf(res)
    const memberships = await db
      .select({
        organizationId: schema.organization.id,
        name: schema.organization.name,
        slug: schema.organization.slug,
        role: schema.member.role,
      })
      .from(schema.member)
      .innerJoin(schema.organization, eq(schema.organization.id, schema.member.organizationId))
      .where(eq(schema.member.userId, user.id))
      .orderBy(asc(schema.member.createdAt))

    const active =
      memberships.find((m) => m.organizationId === session.activeOrganizationId) ??
      memberships[0] ??
      null

    res.json({
      user: { id: user.id, name: user.name, email: user.email },
      organization: active
        ? { id: active.organizationId, name: active.name, slug: active.slug }
        : null,
      role: active && isOrgRole(active.role) ? active.role : null,
      organizations: memberships.map((m) => ({ id: m.organizationId, name: m.name })),
    })
  })

  return router
}
