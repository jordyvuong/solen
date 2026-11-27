import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, slugify } from '@repo/core'
import { schema, type Database } from '@repo/db'
import { asc, count, eq, sql } from 'drizzle-orm'
import { Router } from 'express'
import { z } from 'zod'
import type { Auth } from '../auth/auth'
import { signInProviders, type SsoConfig } from '../auth/providers'
import { HttpError, parseBody } from '../http/errors'

const setupBody = z.object({
  organizationName: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(100),
  email: z.email().max(254),
  password: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
})

/** Arbitrary key for the Postgres advisory lock serializing concurrent setups. */
const SETUP_LOCK = 7_310_001

async function hasUsers(db: Pick<Database, 'select'>) {
  const [row] = await db.select({ value: count() }).from(schema.user)
  return (row?.value ?? 0) > 0
}

/**
 * First-run setup: while no account exists, create the first one as the
 * organization's admin. Afterwards the route answers 409 forever.
 */
export function setupRouter({ auth, db, sso = {} }: { auth: Auth; db: Database; sso?: SsoConfig }) {
  const router = Router()

  // Public: the sign-in screen shows the organization's name and the providers
  // before anyone signs in.
  router.get('/', async (_req, res) => {
    const [organization] = await db
      .select({ name: schema.organization.name })
      .from(schema.organization)
      .orderBy(asc(schema.organization.createdAt))
      .limit(1)
    res.json({
      needsSetup: !(await hasUsers(db)),
      organizationName: organization?.name ?? null,
      providers: signInProviders(sso),
    })
  })

  router.post('/', async (req, res) => {
    const body = parseBody(setupBody, req.body)
    const slug = slugify(body.organizationName) || 'organisation'

    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${SETUP_LOCK})`)
      if (await hasUsers(tx)) throw new HttpError(409, 'already_set_up')

      const { userId } = await auth.api.provisionUser({
        body: { email: body.email, name: body.name, password: body.password },
      })
      try {
        await auth.api.createOrganization({
          body: { name: body.organizationName, slug, userId },
        })
      } catch (error) {
        // Better Auth writes outside this transaction: undo the account so setup can be retried.
        await db.delete(schema.user).where(eq(schema.user.id, userId))
        throw error
      }
    })

    res.status(201).json({ ok: true })
  })

  return router
}
