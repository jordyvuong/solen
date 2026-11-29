import { isOrgRole } from '@repo/core'
import { schema, type Database } from '@repo/db'
import { and, asc, count, eq } from 'drizzle-orm'
import { Router } from 'express'
import { sessionOf } from '../http/session'

/** The signed-in user, their organizations and their role in the active one. */
export function meRouter({ db }: { db: Database }) {
  const router = Router()

  // Behind requireSession (app.ts); also served while the two-factor setup is pending.
  router.get('/', async (_req, res) => {
    const { user, session } = sessionOf(res)
    const memberships = await db
      .select({
        organizationId: schema.organization.id,
        name: schema.organization.name,
        slug: schema.organization.slug,
        role: schema.member.role,
        requireTwoFactor: schema.organization.requireTwoFactor,
        memberSince: schema.member.createdAt,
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
      user: { id: user.id, name: user.name, email: user.email, image: user.image ?? null },
      organization: active
        ? {
            id: active.organizationId,
            name: active.name,
            slug: active.slug,
            memberCount: await memberCount(db, active.organizationId),
            /** When the user joined it ("membre depuis novembre 2026"). */
            memberSince: active.memberSince,
          }
        : null,
      role: active && isOrgRole(active.role) ? active.role : null,
      organizations: memberships.map((m) => ({ id: m.organizationId, name: m.name })),
      security: {
        twoFactorEnabled: Boolean(user.twoFactorEnabled),
        /** The active organization requires it of members with a password. */
        twoFactorRequired: active?.requireTwoFactor ?? false,
        /** The organization requires two-factor authentication and it is not set up yet. */
        twoFactorSetupRequired: res.locals.twoFactorSetupRequired === true,
        hasPassword: await hasPassword(db, user.id),
      },
    })
  })

  return router
}

async function hasPassword(db: Database, userId: string) {
  const [row] = await db
    .select({ id: schema.account.id })
    .from(schema.account)
    .where(and(eq(schema.account.userId, userId), eq(schema.account.providerId, 'credential')))
    .limit(1)
  return Boolean(row)
}

async function memberCount(db: Database, organizationId: string) {
  const [row] = await db
    .select({ value: count() })
    .from(schema.member)
    .where(eq(schema.member.organizationId, organizationId))
  return row?.value ?? 0
}
