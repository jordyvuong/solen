import { randomUUID } from 'node:crypto'
import { emailDomain } from '@repo/core'
import { schema, type Database } from '@repo/db'
import { and, arrayContains, asc, eq, gt, sql } from 'drizzle-orm'
import type { AuditLogger } from '../audit'

const sameEmail = (email: string) => sql`lower(${schema.invitation.email}) = ${email.toLowerCase()}`

function pendingInvitations(db: Database, email: string) {
  return db
    .select({
      id: schema.invitation.id,
      organizationId: schema.invitation.organizationId,
      role: schema.invitation.role,
    })
    .from(schema.invitation)
    .where(
      and(
        sameEmail(email),
        eq(schema.invitation.status, 'pending'),
        gt(schema.invitation.expiresAt, new Date()),
      ),
    )
    .orderBy(asc(schema.invitation.createdAt))
}

function organizationsAllowingDomain(db: Database, email: string) {
  return db
    .select({ id: schema.organization.id })
    .from(schema.organization)
    .where(arrayContains(schema.organization.allowedEmailDomains, [emailDomain(email)]))
    .orderBy(asc(schema.organization.createdAt))
}

/**
 * Whether Google, Microsoft or the company SSO may create an account for this
 * address: it has a pending invitation, or its domain is allowed by an organization.
 */
export async function canJoinWithProvider(db: Database, email: string) {
  const [invitations, organizations] = await Promise.all([
    pendingInvitations(db, email).limit(1),
    organizationsAllowingDomain(db, email).limit(1),
  ])
  return invitations.length > 0 || organizations.length > 0
}

/**
 * Called when a session opens for a user who belongs to no organization yet
 * (first sign-in with a provider): accepts their pending invitations, or joins the
 * organization that allows their domain as a member.
 */
export async function joinOnFirstSignIn(
  db: Database,
  user: { id: string; email: string },
  audit: AuditLogger,
) {
  const invitations = await pendingInvitations(db, user.email)
  if (invitations.length > 0) {
    for (const invitation of invitations) {
      const role = invitation.role ?? 'member'
      await db.transaction(async (tx) => {
        await tx
          .insert(schema.member)
          .values({
            id: randomUUID(),
            organizationId: invitation.organizationId,
            userId: user.id,
            role,
            createdAt: new Date(),
          })
          .onConflictDoNothing()
        await tx
          .update(schema.invitation)
          .set({ status: 'accepted' })
          .where(eq(schema.invitation.id, invitation.id))
      })
      await audit({
        action: 'member.joined',
        organizationId: invitation.organizationId,
        actorId: user.id,
        actorEmail: user.email,
        targetType: 'user',
        targetId: user.id,
        metadata: { via: 'invitation', role },
      })
    }
    return
  }

  const [organization] = await organizationsAllowingDomain(db, user.email).limit(1)
  if (!organization) return
  await db
    .insert(schema.member)
    .values({
      id: randomUUID(),
      organizationId: organization.id,
      userId: user.id,
      role: 'member',
      createdAt: new Date(),
    })
    .onConflictDoNothing()
  await audit({
    action: 'member.joined',
    organizationId: organization.id,
    actorId: user.id,
    actorEmail: user.email,
    targetType: 'user',
    targetId: user.id,
    metadata: { via: 'domain', role: 'member', domain: emailDomain(user.email) },
  })
}

export async function firstMembership(db: Database, userId: string) {
  const [membership] = await db
    .select({ organizationId: schema.member.organizationId })
    .from(schema.member)
    .where(eq(schema.member.userId, userId))
    .orderBy(asc(schema.member.createdAt))
    .limit(1)
  return membership ?? null
}

/**
 * The organization requires two-factor authentication and this user has not set
 * it up. Accounts without a password (signed in through a provider) are exempt:
 * their second factor belongs to the provider.
 */
export async function twoFactorSetupRequired(
  db: Database,
  user: { id: string; twoFactorEnabled?: boolean | null },
  organizationId: string | null | undefined,
) {
  if (user.twoFactorEnabled || !organizationId) return false
  const [row] = await db
    .select({
      required: schema.organization.requireTwoFactor,
      hasPassword: sql<boolean>`exists (
        select 1 from ${schema.account}
        where ${schema.account.userId} = ${user.id} and ${schema.account.providerId} = 'credential'
      )`,
    })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1)
  return Boolean(row?.required && row.hasPassword)
}
