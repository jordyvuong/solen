import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@repo/core'
import { schema, type Database } from '@repo/db'
import { eq } from 'drizzle-orm'
import { Router } from 'express'
import { z } from 'zod'
import { findPendingInvitation, type Auth } from '../auth/auth'
import { HttpError, parseBody } from '../http/errors'

const acceptBody = z.object({
  name: z.string().trim().min(1).max(100),
  password: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
})

/**
 * Public invitation routes, reached from the link in the invitation email.
 * Existing users sign in and use Better Auth's /organization/accept-invitation;
 * new users create their account here, which also accepts the invitation.
 */
export function invitationsRouter({ auth, db }: { auth: Auth; db: Database }) {
  const router = Router()

  async function load(id: string) {
    const invitation = await findPendingInvitation(db, id)
    if (!invitation) throw new HttpError(404, 'invitation_not_found')
    const [existing] = await db
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(eq(schema.user.email, invitation.email.toLowerCase()))
      .limit(1)
    return { invitation, existingUserId: existing?.id ?? null }
  }

  router.get('/:id', async (req, res) => {
    const { invitation, existingUserId } = await load(req.params.id)
    res.json({
      email: invitation.email,
      organizationName: invitation.organizationName,
      inviterName: invitation.inviterName,
      role: invitation.role ?? 'member',
      hasAccount: existingUserId !== null,
    })
  })

  router.post('/:id/accept', async (req, res) => {
    const body = parseBody(acceptBody, req.body)
    const { invitation, existingUserId } = await load(req.params.id)
    if (existingUserId) throw new HttpError(409, 'account_exists')

    const { userId } = await auth.api.provisionUser({
      body: { email: invitation.email, name: body.name, password: body.password },
    })
    await auth.api.addMember({
      body: {
        userId,
        organizationId: invitation.organizationId,
        role: (invitation.role ?? 'member') as 'member',
      },
    })
    await db
      .update(schema.invitation)
      .set({ status: 'accepted' })
      .where(eq(schema.invitation.id, invitation.id))

    res.status(201).json({ ok: true })
  })

  return router
}
