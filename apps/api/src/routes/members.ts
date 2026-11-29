import {
  canManageOrganization,
  handOverError,
  isOrgRole,
  MAX_INVITATIONS_PER_REQUEST,
  ORG_ROLES,
  projectsToHandOver,
  removalError,
  roleChangeError,
  type OrgRole,
} from '@repo/core'
import { schema, type Database } from '@repo/db'
import { APIError } from 'better-auth'
import { fromNodeHeaders } from 'better-auth/node'
import { and, asc, count, eq, inArray, isNull, ne, sql } from 'drizzle-orm'
import { Router, type Response } from 'express'
import { z } from 'zod'
import type { AuditLogger } from '../audit'
import type { Auth } from '../auth/auth'
import { createAudited, type Entry } from '../http/audited'
import { HttpError, parseBody } from '../http/errors'
import { organizationMembers, scopeOf, type Scope } from '../http/projects'
import { sessionOf } from '../http/session'
import type { Publish } from './projects'

const role = z.enum(ORG_ROLES)

const invitationsBody = z.object({
  invitations: z
    .array(z.object({ email: z.email().max(254), role }))
    .min(1)
    .max(MAX_INVITATIONS_PER_REQUEST),
})

const removalBody = z.object({
  /** The new project manager of each project the person was the only one of. */
  successors: z.record(z.uuid(), z.string().min(1)).default({}),
})

/**
 * The organization's members and invitations (page Paramètres → Membres), for its
 * admins. Behind requireSession (app.ts). Role changes and removals go through
 * here only: Better Auth's own endpoints for them are closed in app.ts, so the
 * rules below (one admin at least, a manager on every project) always apply.
 */
export function membersRouter({
  auth,
  db,
  audit,
  publish = () => {},
}: {
  auth: Auth
  db: Database
  audit: AuditLogger
  publish?: Publish
}) {
  const router = Router()
  const audited = createAudited(db, audit)

  async function adminScope(res: Response): Promise<Scope> {
    const s = await scopeOf(db, sessionOf(res))
    if (!canManageOrganization(s.orgRole)) throw new HttpError(403, 'forbidden')
    return s
  }

  /** Every tab of the organization refetches its people, teams and projects. */
  function notify(s: Scope) {
    publish(s.organizationId, { type: 'members.changed' })
  }

  async function adminCount(organizationId: string) {
    const [row] = await db
      .select({ value: count() })
      .from(schema.member)
      .where(and(eq(schema.member.organizationId, organizationId), eq(schema.member.role, 'admin')))
    return row?.value ?? 0
  }

  async function memberOf(organizationId: string, userId: string) {
    const [row] = await db
      .select({
        id: schema.member.id,
        role: schema.member.role,
        name: schema.user.name,
        email: schema.user.email,
      })
      .from(schema.member)
      .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
      .where(
        and(eq(schema.member.organizationId, organizationId), eq(schema.member.userId, userId)),
      )
      .limit(1)
    if (!row || !isOrgRole(row.role)) throw new HttpError(404, 'not_found')
    return { ...row, role: row.role as OrgRole }
  }

  /** The projects (trash included) that would lose their only manager with this person. */
  async function handOvers(organizationId: string, userId: string) {
    const managers = await db
      .select({ projectId: schema.projectMember.projectId, userId: schema.projectMember.userId })
      .from(schema.projectMember)
      .where(
        and(
          eq(schema.projectMember.organizationId, organizationId),
          eq(schema.projectMember.role, 'project_manager'),
        ),
      )
    const ids = projectsToHandOver(userId, managers)
    if (ids.length === 0) return []
    return db
      .select({
        id: schema.project.id,
        name: schema.project.name,
        code: schema.project.code,
        icon: schema.project.icon,
        status: schema.project.status,
        inTrash: sql<boolean>`${schema.project.deletedAt} is not null`,
      })
      .from(schema.project)
      .where(inArray(schema.project.id, ids))
      .orderBy(asc(schema.project.name))
  }

  router.get('/', async (_req, res) => {
    const s = await adminScope(res)
    const projectCount = db
      .select({ userId: schema.projectMember.userId, value: count().as('value') })
      .from(schema.projectMember)
      .innerJoin(schema.project, eq(schema.project.id, schema.projectMember.projectId))
      .where(
        and(
          eq(schema.projectMember.organizationId, s.organizationId),
          isNull(schema.project.deletedAt),
        ),
      )
      .groupBy(schema.projectMember.userId)
      .as('project_count')
    const [members, invitations] = await Promise.all([
      db
        .select({
          userId: schema.member.userId,
          role: schema.member.role,
          joinedAt: schema.member.createdAt,
          name: schema.user.name,
          email: schema.user.email,
          image: schema.user.image,
          projects: sql<number>`coalesce(${projectCount.value}, 0)::int`,
        })
        .from(schema.member)
        .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
        .leftJoin(projectCount, eq(projectCount.userId, schema.member.userId))
        .where(eq(schema.member.organizationId, s.organizationId))
        .orderBy(asc(schema.user.name)),
      db
        .select({
          id: schema.invitation.id,
          email: schema.invitation.email,
          role: schema.invitation.role,
          createdAt: schema.invitation.createdAt,
          expiresAt: schema.invitation.expiresAt,
          inviterName: schema.user.name,
        })
        .from(schema.invitation)
        .leftJoin(schema.user, eq(schema.user.id, schema.invitation.inviterId))
        .where(
          and(
            eq(schema.invitation.organizationId, s.organizationId),
            eq(schema.invitation.status, 'pending'),
          ),
        )
        .orderBy(asc(schema.invitation.createdAt)),
    ])
    res.json({
      members,
      invitations: invitations.map((invitation) => ({
        ...invitation,
        role: invitation.role ?? 'member',
      })),
    })
  })

  /**
   * Invites several people, each with their role. Each address gets its own result:
   * one already in the organization does not stop the others. Inviting someone
   * already invited sends a fresh invitation and cancels the previous one.
   */
  router.post('/invitations', async (req, res) => {
    const body = parseBody(invitationsBody, req.body)
    const s = await adminScope(res)
    const memberEmails = new Set(
      (
        await db
          .select({ email: schema.user.email })
          .from(schema.member)
          .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
          .where(eq(schema.member.organizationId, s.organizationId))
      ).map((row) => row.email.toLowerCase()),
    )
    const results: { email: string; error?: string }[] = []
    const seen = new Set<string>()
    for (const { email: input, role } of body.invitations) {
      const email = input.toLowerCase()
      if (seen.has(email)) continue
      seen.add(email)
      if (memberEmails.has(email)) {
        results.push({ email, error: 'already_member' })
        continue
      }
      try {
        await auth.api.createInvitation({
          body: { email, role, organizationId: s.organizationId },
          headers: fromNodeHeaders(req.headers),
        })
        results.push({ email })
      } catch (error) {
        if (!(error instanceof APIError)) throw error
        results.push({ email, error: String(error.body?.code ?? 'invitation_failed') })
      }
    }
    if (results.some((result) => !result.error)) notify(s)
    res.json({ results })
  })

  router.delete('/invitations/:invitationId', async (req, res) => {
    const s = await adminScope(res)
    const [invitation] = await db
      .select({ id: schema.invitation.id, email: schema.invitation.email })
      .from(schema.invitation)
      .where(
        and(
          eq(schema.invitation.id, req.params.invitationId),
          eq(schema.invitation.organizationId, s.organizationId),
          eq(schema.invitation.status, 'pending'),
        ),
      )
      .limit(1)
    if (!invitation) throw new HttpError(404, 'not_found')
    await audited(req, res, s, async (tx) => {
      await tx
        .update(schema.invitation)
        .set({ status: 'canceled' })
        .where(eq(schema.invitation.id, invitation.id))
      return {
        result: undefined,
        entry: {
          action: 'member.invitation_cancelled',
          targetType: 'invitation',
          targetId: invitation.id,
          metadata: { email: invitation.email },
        },
      }
    })
    notify(s)
    res.status(204).end()
  })

  router.patch('/:userId', async (req, res) => {
    const body = parseBody(z.object({ role }), req.body)
    const s = await adminScope(res)
    const member = await memberOf(s.organizationId, req.params.userId)
    if (member.role === body.role) {
      res.json({ userId: req.params.userId, role: member.role })
      return
    }
    const refusal = roleChangeError({
      isSelf: req.params.userId === s.userId,
      currentRole: member.role,
      nextRole: body.role,
      adminCount: await adminCount(s.organizationId),
    })
    if (refusal) throw new HttpError(409, refusal)
    await audited(req, res, s, async (tx) => {
      await tx.update(schema.member).set({ role: body.role }).where(eq(schema.member.id, member.id))
      return {
        result: undefined,
        entry: {
          action: 'member.role_changed',
          targetType: 'user',
          targetId: req.params.userId,
          metadata: { email: member.email, before: member.role, after: body.role },
        },
      }
    })
    notify(s)
    res.json({ userId: req.params.userId, role: body.role })
  })

  /** What removing this person involves: the projects that need a new manager first. */
  router.get('/:userId/removal', async (req, res) => {
    const s = await adminScope(res)
    const member = await memberOf(s.organizationId, req.params.userId)
    const refusal = removalError({
      isSelf: req.params.userId === s.userId,
      role: member.role,
      adminCount: await adminCount(s.organizationId),
    })
    const [projects, [tasks]] = await Promise.all([
      handOvers(s.organizationId, req.params.userId),
      db
        .select({ value: count() })
        .from(schema.task)
        .where(
          and(
            eq(schema.task.organizationId, s.organizationId),
            eq(schema.task.assigneeId, req.params.userId),
            ne(schema.task.status, 'done'),
          ),
        ),
    ])
    res.json({ refusal, handOvers: projects, openTasks: tasks?.value ?? 0 })
  })

  /**
   * Removes someone from the organization, in one transaction with its audit
   * entries: their projects pass to the chosen successors, they leave every team,
   * their phases and open tasks lose their owner. Their sessions end unless they
   * belong to another organization.
   */
  router.delete('/:userId', async (req, res) => {
    const body = parseBody(removalBody, req.body ?? {})
    const s = await adminScope(res)
    const userId = req.params.userId
    const member = await memberOf(s.organizationId, userId)
    const refusal = removalError({
      isSelf: userId === s.userId,
      role: member.role,
      adminCount: await adminCount(s.organizationId),
    })
    if (refusal) throw new HttpError(409, refusal)
    const required = (await handOvers(s.organizationId, userId)).map((project) => project.id)
    const missing = handOverError(
      userId,
      required,
      body.successors,
      await organizationMembers(db, s.organizationId),
    )
    if (missing) throw new HttpError(409, missing)

    await audited(req, res, s, async (tx) => {
      const entries: Entry[] = []

      for (const projectId of required) {
        const successor = body.successors[projectId]!
        const [current] = await tx
          .select({ role: schema.projectMember.role })
          .from(schema.projectMember)
          .where(
            and(
              eq(schema.projectMember.projectId, projectId),
              eq(schema.projectMember.userId, successor),
            ),
          )
          .limit(1)
        await tx
          .insert(schema.projectMember)
          .values({
            projectId,
            organizationId: s.organizationId,
            userId: successor,
            role: 'project_manager',
            addedBy: s.userId,
          })
          .onConflictDoUpdate({
            target: [schema.projectMember.projectId, schema.projectMember.userId],
            set: { role: 'project_manager' },
          })
        entries.push(
          current
            ? {
                action: 'project.member_role_changed',
                targetType: 'project',
                targetId: projectId,
                metadata: { userId: successor, before: current.role, after: 'project_manager' },
              }
            : {
                action: 'project.member_added',
                targetType: 'project',
                targetId: projectId,
                metadata: { userId: successor, role: 'project_manager' },
              },
        )
      }

      const teams = await tx
        .delete(schema.projectMember)
        .where(
          and(
            eq(schema.projectMember.organizationId, s.organizationId),
            eq(schema.projectMember.userId, userId),
          ),
        )
        .returning({ projectId: schema.projectMember.projectId, role: schema.projectMember.role })
      for (const team of teams) {
        entries.push({
          action: 'project.member_removed',
          targetType: 'project',
          targetId: team.projectId,
          metadata: { userId, role: team.role },
        })
      }
      await tx
        .delete(schema.phaseApprover)
        .where(
          and(
            eq(schema.phaseApprover.organizationId, s.organizationId),
            eq(schema.phaseApprover.userId, userId),
          ),
        )
      await tx
        .update(schema.projectPhase)
        .set({ ownerId: null })
        .where(
          and(
            eq(schema.projectPhase.organizationId, s.organizationId),
            eq(schema.projectPhase.ownerId, userId),
          ),
        )
      // Done tasks keep who did them; open ones are free for someone else to take.
      const freed = await tx
        .update(schema.task)
        .set({ assigneeId: null })
        .where(
          and(
            eq(schema.task.organizationId, s.organizationId),
            eq(schema.task.assigneeId, userId),
            ne(schema.task.status, 'done'),
          ),
        )
        .returning({ id: schema.task.id, projectId: schema.task.projectId })
      if (freed.length > 0) {
        await tx.insert(schema.taskEvent).values(
          freed.map((task) => ({
            organizationId: s.organizationId,
            projectId: task.projectId,
            taskId: task.id,
            actorId: s.userId,
            kind: 'assignee',
            data: { from: userId, to: null },
          })),
        )
      }

      await tx.delete(schema.member).where(eq(schema.member.id, member.id))
      entries.push({
        action: 'member.removed',
        targetType: 'user',
        targetId: userId,
        metadata: {
          email: member.email,
          role: member.role,
          successors: body.successors,
          freedTasks: freed.length,
        },
      })
      return { result: undefined, entry: entries }
    })

    await endSessionsIfNoOrganization(auth, db, userId)
    notify(s)
    res.status(204).end()
  })

  return router
}

/** Someone without any organization left has nothing to open: their sessions end. */
async function endSessionsIfNoOrganization(auth: Auth, db: Database, userId: string) {
  const [other] = await db
    .select({ id: schema.member.id })
    .from(schema.member)
    .where(eq(schema.member.userId, userId))
    .limit(1)
  if (other) return
  const { internalAdapter } = await auth.$context
  await internalAdapter.deleteUserSessions(userId)
}
