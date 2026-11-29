import { canManageOrganization, MAX_ALLOWED_DOMAINS, normalizeDomain } from '@repo/core'
import { schema, type Database } from '@repo/db'
import { eq } from 'drizzle-orm'
import { Router } from 'express'
import { z } from 'zod'
import type { AuditLogger } from '../audit'
import { HttpError, parseBody } from '../http/errors'
import { activeRole, sessionOf } from '../http/session'
import { validationSettings } from '../http/settings'

const securityBody = z
  .object({
    requireTwoFactor: z.boolean(),
    allowedEmailDomains: z.array(z.string().max(253)).max(MAX_ALLOWED_DOMAINS),
  })
  .partial()

/** Security settings of the active organization, for its admins. Behind requireSession (app.ts). */
export function organizationRouter({ db, audit }: { db: Database; audit: AuditLogger }) {
  const router = Router()

  async function adminOf(res: Parameters<typeof sessionOf>[0]) {
    const session = sessionOf(res)
    const { organizationId, role } = await activeRole(db, session)
    if (!canManageOrganization(role)) throw new HttpError(403, 'forbidden')
    return { session, organizationId }
  }

  async function settings(organizationId: string) {
    const [row] = await db
      .select({
        requireTwoFactor: schema.organization.requireTwoFactor,
        allowedEmailDomains: schema.organization.allowedEmailDomains,
      })
      .from(schema.organization)
      .where(eq(schema.organization.id, organizationId))
      .limit(1)
    if (!row) throw new HttpError(404, 'not_found')
    return row
  }

  router.get('/security', async (_req, res) => {
    const { organizationId } = await adminOf(res)
    res.json(await settings(organizationId))
  })

  router.patch('/security', async (req, res) => {
    const body = parseBody(securityBody, req.body)
    const { session, organizationId } = await adminOf(res)

    let allowedEmailDomains: string[] | undefined
    if (body.allowedEmailDomains) {
      allowedEmailDomains = []
      for (const input of body.allowedEmailDomains) {
        const result = normalizeDomain(input)
        if ('error' in result) throw new HttpError(400, `${result.error}_domain`)
        if (!allowedEmailDomains.includes(result.domain)) allowedEmailDomains.push(result.domain)
      }
    }
    // Requiring it without having it would lock the admin out of their own settings.
    if (body.requireTwoFactor && !session.user.twoFactorEnabled) {
      throw new HttpError(409, 'two_factor_not_enabled')
    }

    const before = await settings(organizationId)
    const changes = {
      ...(body.requireTwoFactor !== undefined && { requireTwoFactor: body.requireTwoFactor }),
      ...(allowedEmailDomains && { allowedEmailDomains }),
    }
    if (Object.keys(changes).length > 0) {
      await db
        .update(schema.organization)
        .set(changes)
        .where(eq(schema.organization.id, organizationId))
      await audit({
        action: 'organization.security_updated',
        organizationId,
        actorId: session.user.id,
        actorEmail: session.user.email,
        targetType: 'organization',
        targetId: organizationId,
        metadata: { before, after: { ...before, ...changes } },
        ipAddress: req.ip ?? null,
        userAgent: req.get('user-agent') ?? null,
      })
    }
    res.json(await settings(organizationId))
  })

  /** Validation rules (ADR 0004): today, whether the direction approves each launch. */
  router.get('/validations', async (_req, res) => {
    const { organizationId } = await adminOf(res)
    res.json(await validationSettings(db, organizationId))
  })

  router.patch('/validations', async (req, res) => {
    const body = parseBody(z.object({ launchApproval: z.boolean() }).partial(), req.body)
    const { session, organizationId } = await adminOf(res)
    const before = await validationSettings(db, organizationId)
    if (Object.keys(body).length > 0) {
      const after = { ...before, ...body }
      await db.transaction(async (tx) => {
        await tx
          .insert(schema.organizationSettings)
          .values({ organizationId, ...after })
          .onConflictDoUpdate({ target: schema.organizationSettings.organizationId, set: after })
        await audit(
          {
            action: 'organization.validations_updated',
            organizationId,
            actorId: session.user.id,
            actorEmail: session.user.email,
            targetType: 'organization',
            targetId: organizationId,
            metadata: { before, after },
            ipAddress: req.ip ?? null,
            userAgent: req.get('user-agent') ?? null,
          },
          tx,
        )
      })
    }
    res.json(await validationSettings(db, organizationId))
  })

  return router
}
