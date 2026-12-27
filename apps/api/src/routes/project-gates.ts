import {
  EVIDENCE_TITLE_MAX,
  canBeApprover,
  canDecide,
  canEditProject,
  canRequestGate,
  canValidateDirectly,
  canViewProject,
  canStart,
  COMMENT_MAX,
  CRITERION_LABEL_MAX,
  DECISIONS,
  decidingApprovers,
  decisionError,
  evaluatePhaseGate,
  gateOutcome,
  gateSubject,
  isPhaseLocked,
  isProjectRole,
  isSelfValidation,
  MAX_CRITERIA,
  MAX_RESERVATIONS,
  requestableGate,
  RESERVATION_LABEL,
  RESERVATION_MAX,
  type Decision,
  type GateStatus,
  type ProjectRole,
} from '@repo/core'
import { schema, type Database } from '@repo/db'
import type { EmailJob, SlackJob } from '@repo/queue'
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import type { Response, Router } from 'express'
import { z } from 'zod'
import type { Audited, Entry, Tx } from '../http/audited'
import { HttpError, parseBody } from '../http/errors'
import { loadEditableProject, loadProject, type Scope } from '../http/projects'
import { sessionOf } from '../http/session'
import { validationSettings } from '../http/settings'
import { freezeAtLaunch, photographSpec, type LiveReader } from '../http/spec-versions'
import { insertTasks } from '../http/tasks'

/** What the gate routes share with the projects router. */
export interface GateContext {
  db: Database
  scope: (res: Response) => Promise<Scope>
  audited: Audited
  notify: (s: Scope, projectId: string) => void
  enqueueEmail: (job: EmailJob) => Promise<void>
  enqueueSlack: (job: SlackJob) => Promise<void>
  appUrl: string
  liveDocument?: LiveReader
}

type Project = typeof schema.project.$inferSelect
type Phase = typeof schema.projectPhase.$inferSelect
type Gate = typeof schema.gate.$inferSelect

const evidence = z
  .url({ protocol: /^https?$/ })
  .max(2000)
  .nullable()
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || null)
    .nullable()
    .optional()

const isApproved = (status: GateStatus) =>
  status === 'approved' || status === 'approved_with_reservations'

/** Everything about gates a project page shows: by phase, and the project's requests. */
export async function gateDetails(db: Database, projectId: string) {
  const [criteria, approvers, reservations, gates] = await Promise.all([
    db
      .select({
        id: schema.phaseCriterion.id,
        phaseId: schema.phaseCriterion.phaseId,
        position: schema.phaseCriterion.position,
        label: schema.phaseCriterion.label,
        status: schema.phaseCriterion.status,
        evidenceUrl: schema.phaseCriterion.evidenceUrl,
        evidenceTitle: schema.phaseCriterion.evidenceTitle,
        evidenceFileId: schema.projectFile.id,
        evidenceFileName: schema.projectFile.name,
        evidenceFolderId: schema.projectFile.folderId,
        waivedReason: schema.phaseCriterion.waivedReason,
        resolvedBy: schema.phaseCriterion.resolvedBy,
        resolvedAt: schema.phaseCriterion.resolvedAt,
      })
      .from(schema.phaseCriterion)
      // A proof file in the trash is no proof: it shows again if restored.
      .leftJoin(
        schema.projectFile,
        and(
          eq(schema.projectFile.id, schema.phaseCriterion.evidenceFileId),
          isNull(schema.projectFile.deletedAt),
        ),
      )
      .where(eq(schema.phaseCriterion.projectId, projectId))
      .orderBy(asc(schema.phaseCriterion.position)),
    db
      .select({ phaseId: schema.phaseApprover.phaseId, userId: schema.phaseApprover.userId })
      .from(schema.phaseApprover)
      .where(eq(schema.phaseApprover.projectId, projectId)),
    // Reservations are tasks to lift (ADR 0005), shown as such by the gates.
    db
      .select({
        id: schema.task.id,
        phaseId: schema.task.phaseId,
        label: schema.task.title,
        gateId: schema.task.sourceGateId,
        createdAt: schema.task.createdAt,
        liftedAt: schema.task.completedAt,
      })
      .from(schema.task)
      .where(
        and(
          eq(schema.task.projectId, projectId),
          isNotNull(schema.task.sourceGateId),
          isNull(schema.task.deletedAt),
        ),
      )
      .orderBy(asc(schema.task.createdAt)),
    db
      .select({
        id: schema.gate.id,
        kind: schema.gate.kind,
        phaseId: schema.gate.phaseId,
        status: schema.gate.status,
        message: schema.gate.message,
        requestedBy: schema.gate.requestedBy,
        requesterName: schema.user.name,
        createdAt: schema.gate.createdAt,
        decidedAt: schema.gate.decidedAt,
      })
      .from(schema.gate)
      .leftJoin(schema.user, eq(schema.user.id, schema.gate.requestedBy))
      .where(eq(schema.gate.projectId, projectId))
      .orderBy(desc(schema.gate.createdAt)),
  ])
  const validations =
    gates.length === 0
      ? []
      : await db
          .select({
            gateId: schema.validation.subjectId,
            approverId: schema.validation.approverId,
            approverName: schema.user.name,
            decision: schema.validation.decision,
            comment: schema.validation.comment,
            reservations: schema.validation.reservations,
            createdAt: schema.validation.createdAt,
          })
          .from(schema.validation)
          .leftJoin(schema.user, eq(schema.user.id, schema.validation.approverId))
          .where(
            and(
              eq(schema.validation.subjectType, 'gate'),
              inArray(
                schema.validation.subjectId,
                gates.map((g) => g.id),
              ),
            ),
          )
          .orderBy(asc(schema.validation.createdAt))

  return {
    criteria,
    approvers,
    reservations,
    gates: gates.map((g) => ({
      ...g,
      validations: validations.filter((v) => v.gateId === g.id).map(({ gateId: _, ...v }) => v),
    })),
  }
}

/** Criteria, approvers, gate requests and decisions, start and close of a project. */
export function registerGateRoutes(
  router: Router,
  { db, scope, audited, notify, enqueueEmail, enqueueSlack, appUrl, liveDocument }: GateContext,
) {
  const projectUrl = (project: Project) => `${appUrl}/projets/${project.id}`

  async function loadPhase(projectId: string, phaseId: string) {
    const [phase] = await db
      .select()
      .from(schema.projectPhase)
      .where(and(eq(schema.projectPhase.id, phaseId), eq(schema.projectPhase.projectId, projectId)))
      .limit(1)
    if (!phase) throw new HttpError(404, 'not_found')
    return phase
  }

  async function loadCriterion(phaseId: string, criterionId: string) {
    const [criterion] = await db
      .select()
      .from(schema.phaseCriterion)
      .where(
        and(eq(schema.phaseCriterion.id, criterionId), eq(schema.phaseCriterion.phaseId, phaseId)),
      )
      .limit(1)
    if (!criterion) throw new HttpError(404, 'not_found')
    return criterion
  }

  async function loadGate(projectId: string, gateId: string) {
    const [found] = await db
      .select()
      .from(schema.gate)
      .where(and(eq(schema.gate.id, gateId), eq(schema.gate.projectId, projectId)))
      .limit(1)
    if (!found) throw new HttpError(404, 'not_found')
    return found
  }

  async function team(projectId: string) {
    return db
      .select({
        userId: schema.projectMember.userId,
        role: schema.projectMember.role,
        name: schema.user.name,
        email: schema.user.email,
      })
      .from(schema.projectMember)
      .innerJoin(schema.user, eq(schema.user.id, schema.projectMember.userId))
      .where(eq(schema.projectMember.projectId, projectId))
  }

  /** Designated approvers: of the phase, or the project's approvers for the acceptance. */
  async function approverIdsOf(found: Pick<Gate, 'kind' | 'phaseId' | 'projectId'>) {
    if (found.kind === 'phase' && found.phaseId) {
      const rows = await db
        .select({ userId: schema.phaseApprover.userId })
        .from(schema.phaseApprover)
        .where(eq(schema.phaseApprover.phaseId, found.phaseId))
      return rows.map((row) => row.userId)
    }
    if (found.kind === 'acceptance') {
      return (await team(found.projectId))
        .filter((member) => member.role === 'approver')
        .map((member) => member.userId)
    }
    return []
  }

  /** Who is told that a decision is awaited: the approvers, or the direction for a launch. */
  async function decidersToTell(found: Gate, project: Project, s: Scope) {
    if (found.kind === 'launch') {
      return db
        .select({ userId: schema.member.userId, name: schema.user.name, email: schema.user.email })
        .from(schema.member)
        .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
        .where(
          and(
            eq(schema.member.organizationId, s.organizationId),
            inArray(schema.member.role, ['executive', 'admin']),
          ),
        )
    }
    // The approvers who decide (the requester aside), or the managers without any.
    const ids = decidingApprovers({
      approverIds: await approverIdsOf(found),
      requestedBy: found.requestedBy,
    })
    const members = await team(project.id)
    return ids.length > 0
      ? members.filter((member) => ids.includes(member.userId))
      : members.filter((member) => member.role === 'project_manager')
  }

  /** Emails are a courtesy: a queue outage never undoes a decision already written. */
  async function send(jobs: EmailJob[]) {
    for (const job of jobs) {
      try {
        await enqueueEmail(job)
      } catch (error) {
        console.error('gate email not queued', job.template, error)
      }
    }
  }

  /** Announcements too: a queue outage never undoes what is written. */
  async function announce(...jobs: SlackJob[]) {
    for (const job of jobs) {
      try {
        await enqueueSlack(job)
      } catch (error) {
        console.error('slack announcement not queued', job.type, error)
      }
    }
  }

  /** The request as it now stands, then the phase its decision opened, if any. */
  async function announceGate(s: Scope, gateId: string, startedPhaseId: string | null = null) {
    const { organizationId } = s
    await announce({ type: 'gate', organizationId, gateId })
    if (startedPhaseId) {
      await announce({ type: 'phase-started', organizationId, phaseId: startedPhaseId })
    }
  }

  /** A team member who works on the project (not a guest), or an admin. */
  function canCheck(s: Scope, projectRole: ProjectRole | null) {
    return (projectRole !== null && projectRole !== 'guest') || s.orgRole === 'admin'
  }

  // Criteria

  router.post('/:projectId/phases/:phaseId/criteria', async (req, res) => {
    const body = parseBody(
      z.object({ label: z.string().trim().min(1).max(CRITERION_LABEL_MAX) }),
      req.body,
    )
    const s = await scope(res)
    const { project } = await loadEditableProject(db, s, req.params.projectId)
    const phase = await loadPhase(project.id, req.params.phaseId)
    if (isPhaseLocked(phase.status)) throw new HttpError(409, 'phase_locked')
    const [{ total } = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(schema.phaseCriterion)
      .where(eq(schema.phaseCriterion.phaseId, phase.id))
    if (total >= MAX_CRITERIA) throw new HttpError(409, 'too_many_criteria')
    const [criterion] = await db
      .insert(schema.phaseCriterion)
      .values({
        organizationId: s.organizationId,
        projectId: project.id,
        phaseId: phase.id,
        position: total,
        label: body.label,
      })
      .returning()
    notify(s, project.id)
    res.status(201).json(criterion)
  })

  router.patch('/:projectId/phases/:phaseId/criteria/:criterionId', async (req, res) => {
    const body = parseBody(
      z
        .object({
          label: z.string().trim().min(1).max(CRITERION_LABEL_MAX),
          evidenceUrl: evidence,
        })
        .partial(),
      req.body,
    )
    const s = await scope(res)
    const { project } = await loadEditableProject(db, s, req.params.projectId)
    const phase = await loadPhase(project.id, req.params.phaseId)
    if (isPhaseLocked(phase.status)) throw new HttpError(409, 'phase_locked')
    const criterion = await loadCriterion(phase.id, req.params.criterionId)
    const [updated] =
      Object.keys(body).length === 0
        ? [criterion]
        : await db
            .update(schema.phaseCriterion)
            .set(body)
            .where(eq(schema.phaseCriterion.id, criterion.id))
            .returning()
    notify(s, project.id)
    res.json(updated)
  })

  router.delete('/:projectId/phases/:phaseId/criteria/:criterionId', async (req, res) => {
    const s = await scope(res)
    const { project } = await loadEditableProject(db, s, req.params.projectId)
    const phase = await loadPhase(project.id, req.params.phaseId)
    if (isPhaseLocked(phase.status)) throw new HttpError(409, 'phase_locked')
    const criterion = await loadCriterion(phase.id, req.params.criterionId)
    await db.transaction(async (tx) => {
      await tx.delete(schema.phaseCriterion).where(eq(schema.phaseCriterion.id, criterion.id))
      await tx
        .update(schema.phaseCriterion)
        .set({ position: sql`${schema.phaseCriterion.position} - 1` })
        .where(
          and(
            eq(schema.phaseCriterion.phaseId, phase.id),
            sql`${schema.phaseCriterion.position} > ${criterion.position}`,
          ),
        )
    })
    notify(s, project.id)
    res.status(204).end()
  })

  /** Checked by someone of the team, with its proof if any; a phase done stays as it was. */
  router.post('/:projectId/phases/:phaseId/criteria/:criterionId/check', async (req, res) => {
    const body = parseBody(
      z.object({
        evidenceUrl: evidence.optional(),
        evidenceTitle: optionalText(EVIDENCE_TITLE_MAX),
        evidenceFileId: z.uuid().nullable().optional(),
      }),
      req.body ?? {},
    )
    const s = await scope(res)
    const { project, access } = await loadProject(db, s, req.params.projectId)
    if (!canCheck(s, access.projectRole)) throw new HttpError(403, 'forbidden')
    if (project.status === 'closed') throw new HttpError(409, 'project_closed')
    const phase = await loadPhase(project.id, req.params.phaseId)
    if (phase.status === 'done') throw new HttpError(409, 'phase_locked')
    const criterion = await loadCriterion(phase.id, req.params.criterionId)
    if (body.evidenceFileId) {
      // A file of this project, not in the trash.
      const [file] = await db
        .select({ id: schema.projectFile.id })
        .from(schema.projectFile)
        .where(
          and(
            eq(schema.projectFile.id, body.evidenceFileId),
            eq(schema.projectFile.projectId, project.id),
            isNull(schema.projectFile.deletedAt),
          ),
        )
        .limit(1)
      if (!file) throw new HttpError(400, 'file_not_found')
    }
    const [updated] = await db
      .update(schema.phaseCriterion)
      .set({
        status: 'checked',
        checkedByTasks: false,
        waivedReason: null,
        resolvedBy: s.userId,
        resolvedAt: new Date(),
        // One proof: a link, or a file of the project.
        ...(body.evidenceUrl !== undefined && {
          evidenceUrl: body.evidenceUrl,
          evidenceTitle: body.evidenceTitle ?? null,
          evidenceFileId: null,
        }),
        ...(body.evidenceFileId !== undefined && {
          evidenceFileId: body.evidenceFileId,
          evidenceUrl: null,
          evidenceTitle: null,
        }),
      })
      .where(eq(schema.phaseCriterion.id, criterion.id))
      .returning()
    notify(s, project.id)
    res.json(updated)
  })

  router.post('/:projectId/phases/:phaseId/criteria/:criterionId/uncheck', async (req, res) => {
    const s = await scope(res)
    const { project, access } = await loadProject(db, s, req.params.projectId)
    if (!canCheck(s, access.projectRole)) throw new HttpError(403, 'forbidden')
    if (project.status === 'closed') throw new HttpError(409, 'project_closed')
    const phase = await loadPhase(project.id, req.params.phaseId)
    if (phase.status === 'done') throw new HttpError(409, 'phase_locked')
    const criterion = await loadCriterion(phase.id, req.params.criterionId)
    const [updated] = await db
      .update(schema.phaseCriterion)
      .set({
        status: 'unchecked',
        checkedByTasks: false,
        waivedReason: null,
        resolvedBy: null,
        resolvedAt: null,
      })
      .where(eq(schema.phaseCriterion.id, criterion.id))
      .returning()
    notify(s, project.id)
    res.json(updated)
  })

  /**
   * "Explicitement levé par le valideur": during the review of the phase, by
   * someone who decides on it, with a reason. Audited.
   */
  router.post('/:projectId/phases/:phaseId/criteria/:criterionId/waive', async (req, res) => {
    const body = parseBody(
      z.object({ reason: z.string().trim().min(1).max(COMMENT_MAX) }),
      req.body,
    )
    const s = await scope(res)
    const { project, access } = await loadProject(db, s, req.params.projectId)
    const phase = await loadPhase(project.id, req.params.phaseId)
    const [pending] = await db
      .select()
      .from(schema.gate)
      .where(and(eq(schema.gate.phaseId, phase.id), eq(schema.gate.status, 'pending')))
      .limit(1)
    const who = {
      kind: 'phase' as const,
      orgRole: s.orgRole,
      projectRole: access.projectRole,
      userId: s.userId,
      approverIds: await approverIdsOf({ kind: 'phase', phaseId: phase.id, projectId: project.id }),
    }
    // During a review, those who decide on it; otherwise the manager who validates
    // the phase alone (no one else to decide), before validating it directly.
    const allowed = pending
      ? canDecide({ ...who, requestedBy: pending.requestedBy })
      : phase.status === 'in_progress' && canValidateDirectly(who)
    if (!pending && !allowed && phase.status === 'in_progress') {
      throw new HttpError(409, 'gate_not_pending')
    }
    if (!allowed) throw new HttpError(403, 'forbidden')
    const criterion = await loadCriterion(phase.id, req.params.criterionId)
    const updated = await audited(req, res, s, async (tx) => {
      const [row] = await tx
        .update(schema.phaseCriterion)
        .set({
          status: 'waived',
          checkedByTasks: false,
          waivedReason: body.reason,
          resolvedBy: s.userId,
          resolvedAt: new Date(),
        })
        .where(eq(schema.phaseCriterion.id, criterion.id))
        .returning()
      return {
        result: row,
        entry: {
          action: 'criterion.waived',
          targetType: 'phase',
          targetId: phase.id,
          metadata: { projectId: project.id, criterion: criterion.label, reason: body.reason },
        },
      }
    })
    notify(s, project.id)
    res.json(updated)
  })

  // Approvers

  router.put('/:projectId/phases/:phaseId/approvers', async (req, res) => {
    const body = parseBody(z.object({ userIds: z.array(z.string().min(1)).max(20) }), req.body)
    const s = await scope(res)
    const { project } = await loadEditableProject(db, s, req.params.projectId)
    const phase = await loadPhase(project.id, req.params.phaseId)
    if (isPhaseLocked(phase.status)) throw new HttpError(409, 'phase_locked')
    const userIds = [...new Set(body.userIds)]
    const members = await team(project.id)
    for (const userId of userIds) {
      const member = members.find((m) => m.userId === userId)
      if (!member || !canBeApprover(member.role)) throw new HttpError(400, 'approver_not_eligible')
    }
    const before = (
      await approverIdsOf({ kind: 'phase', phaseId: phase.id, projectId: project.id })
    )
      .slice()
      .sort()
    await audited(req, res, s, async (tx) => {
      await tx.delete(schema.phaseApprover).where(eq(schema.phaseApprover.phaseId, phase.id))
      if (userIds.length > 0) {
        await tx.insert(schema.phaseApprover).values(
          userIds.map((userId) => ({
            organizationId: s.organizationId,
            projectId: project.id,
            phaseId: phase.id,
            userId,
          })),
        )
      }
      return {
        result: undefined,
        entry: {
          action: 'phase.approvers_changed',
          targetType: 'phase',
          targetId: phase.id,
          metadata: { projectId: project.id, before, after: userIds.slice().sort() },
        },
      }
    })
    notify(s, project.id)
    res.json({ userIds })
  })

  // Life cycle

  /** Asks for the gate of the project's status: its launch, its current phase, its acceptance. */
  /**
   * Asks for the gate of the project's current status. When no one else would
   * decide on it, the manager does not ask themselves: they validate directly
   * (`decision` given), the request and its decision written together.
   */
  router.post('/:projectId/gates', async (req, res) => {
    const body = parseBody(
      z.object({
        message: optionalText(COMMENT_MAX),
        // A direct validation: no refusal of one's own phase.
        decision: z.enum(['approve', 'approve_with_reservations']).optional(),
        reservations: z
          .array(z.string().trim().min(1).max(RESERVATION_MAX))
          .max(MAX_RESERVATIONS)
          .default([]),
      }),
      req.body ?? {},
    )
    const s = await scope(res)
    const { project, access } = await loadProject(db, s, req.params.projectId)
    const kind = requestableGate(project.status, await validationSettings(db, s.organizationId))
    if (!kind) throw new HttpError(409, 'no_gate_to_request')
    const projectRole = isProjectRole(access.projectRole) ? access.projectRole : null
    if (!canRequestGate(kind, { orgRole: s.orgRole, projectRole })) {
      throw new HttpError(403, 'forbidden')
    }

    let phase: Phase | null = null
    if (kind === 'phase') {
      const [current] = await db
        .select()
        .from(schema.projectPhase)
        .where(
          and(
            eq(schema.projectPhase.projectId, project.id),
            eq(schema.projectPhase.status, 'in_progress'),
          ),
        )
        .orderBy(asc(schema.projectPhase.position))
        .limit(1)
      if (!current) throw new HttpError(409, 'no_current_phase')
      const [{ total } = { total: 0 }] = await db
        .select({ total: sql<number>`count(*)::int` })
        .from(schema.phaseCriterion)
        .where(eq(schema.phaseCriterion.phaseId, current.id))
      // A phase closes on proof: no criterion, nothing to examine.
      if (total === 0) throw new HttpError(409, 'no_criteria')
      phase = current
    }
    if (kind === 'acceptance') {
      const [accepted] = await db
        .select({ id: schema.gate.id })
        .from(schema.gate)
        .where(
          and(
            eq(schema.gate.projectId, project.id),
            eq(schema.gate.kind, 'acceptance'),
            inArray(schema.gate.status, ['approved', 'approved_with_reservations']),
          ),
        )
        .limit(1)
      if (accepted) throw new HttpError(409, 'already_accepted')
    }

    const approverIds = await approverIdsOf({
      kind,
      phaseId: phase?.id ?? null,
      projectId: project.id,
    })
    const who = { kind, orgRole: s.orgRole, projectRole, userId: s.userId, approverIds }
    const direct = canValidateDirectly(who)
    if (body.decision && !direct) throw new HttpError(403, 'forbidden')
    if (!body.decision && direct) throw new HttpError(409, 'validate_directly')
    const reservations = body.decision === 'approve_with_reservations' ? body.reservations : []
    if (body.decision) {
      const invalid = decisionError(body.decision, body.message, reservations)
      if (invalid) throw new HttpError(400, invalid)
    }
    if (body.decision && phase) {
      const criteria = await db
        .select({ id: schema.phaseCriterion.id, status: schema.phaseCriterion.status })
        .from(schema.phaseCriterion)
        .where(eq(schema.phaseCriterion.phaseId, phase.id))
      const result = evaluatePhaseGate({ criteria })
      if (!result.canValidate) {
        res.status(409).json({ error: 'gate_blocked', blockers: result.blockers })
        return
      }
    }

    let startedPhaseId: string | null = null
    const created = await audited(req, res, s, async (tx) => {
      const [row] = await tx
        .insert(schema.gate)
        .values({
          organizationId: s.organizationId,
          projectId: project.id,
          phaseId: phase?.id ?? null,
          kind,
          message: body.message ?? null,
          requestedBy: s.userId,
        })
        .returning()
      if (!row) throw new Error('gate insert returned nothing')
      const requested: Entry = {
        action: 'gate.requested',
        targetType: 'project',
        targetId: project.id,
        metadata: {
          gateId: row.id,
          kind,
          phaseId: phase?.id ?? null,
          direct: Boolean(body.decision),
        },
      }
      if (!body.decision) {
        if (phase) {
          await tx
            .update(schema.projectPhase)
            .set({ status: 'in_review' })
            .where(eq(schema.projectPhase.id, phase.id))
        }
        return { result: row, entry: requested }
      }

      // Validated directly: the decision, then its effect (next phase, reservations).
      const [decision] = await tx
        .insert(schema.validation)
        .values({
          organizationId: s.organizationId,
          projectId: project.id,
          subjectType: 'gate',
          subjectId: row.id,
          approverId: s.userId,
          decision: body.decision,
          comment: body.message ?? null,
          reservations,
        })
        .returning()
      if (!decision) throw new Error('validation insert returned nothing')
      const status: Exclude<GateStatus, 'pending' | 'cancelled'> =
        body.decision === 'approve_with_reservations' ? 'approved_with_reservations' : 'approved'
      startedPhaseId = await decide(tx, project, row, phase, status, [decision], s)
      return {
        result: { ...row, status },
        entry: [
          requested,
          {
            action: `validation.${validationAction(body.decision)}`,
            targetType: 'project',
            targetId: project.id,
            metadata: {
              gateId: row.id,
              kind,
              phaseId: phase?.id ?? null,
              comment: body.message ?? null,
              reservations,
              selfValidation: true,
            },
          },
          {
            action: 'gate.decided',
            targetType: 'project',
            targetId: project.id,
            metadata: { gateId: row.id, kind, phaseId: phase?.id ?? null, status },
          },
        ],
      }
    }).catch((error: unknown) => {
      // Two requests at once: the unique index keeps a single pending gate.
      const cause = (error as { cause?: { code?: string } }).cause ?? error
      if ((cause as { code?: string }).code === '23505') throw new HttpError(409, 'gate_pending')
      throw error
    })
    notify(s, project.id)
    await announceGate(s, created.id, startedPhaseId)
    if (body.decision) {
      res.status(201).json(created)
      return
    }

    const requester = sessionOf(res).user
    const subject = gateSubject(kind, phase)
    await send(
      (await decidersToTell(created, project, s))
        .filter((person) => person.userId !== s.userId)
        .map((person) => ({
          template: 'gate-requested' as const,
          to: person.email,
          data: {
            name: person.name,
            requesterName: requester.name,
            projectName: project.name,
            subject,
            message: created.message,
            url: projectUrl(project),
          },
        })),
    )
    res.status(201).json(created)
  })

  /** The requester withdraws a request still pending: the phase goes back in progress. */
  router.post('/:projectId/gates/:gateId/cancel', async (req, res) => {
    const s = await scope(res)
    const { project, access } = await loadProject(db, s, req.params.projectId)
    const found = await loadGate(project.id, req.params.gateId)
    // Its requester, or the manager.
    const projectRole = isProjectRole(access.projectRole) ? access.projectRole : null
    if (found.requestedBy !== s.userId && !canEditProject({ orgRole: s.orgRole, projectRole })) {
      throw new HttpError(403, 'forbidden')
    }
    if (found.status !== 'pending') throw new HttpError(409, 'gate_not_pending')
    await audited(req, res, s, async (tx) => {
      await tx
        .update(schema.gate)
        .set({ status: 'cancelled', decidedAt: new Date() })
        .where(eq(schema.gate.id, found.id))
      if (found.phaseId) {
        await tx
          .update(schema.projectPhase)
          .set({ status: 'in_progress' })
          .where(eq(schema.projectPhase.id, found.phaseId))
      }
      return {
        result: undefined,
        entry: {
          action: 'gate.cancelled',
          targetType: 'project',
          targetId: project.id,
          metadata: { gateId: found.id, kind: found.kind, phaseId: found.phaseId },
        },
      }
    })
    notify(s, project.id)
    await announceGate(s, found.id)
    res.status(204).end()
  })

  /**
   * A decision on a pending gate: approve, approve with reservations, or refuse
   * (with a comment). Once every approver has decided (one for a launch, or
   * without approvers), the gate is decided and the project moves on.
   */
  router.post('/:projectId/gates/:gateId/decisions', async (req, res) => {
    const body = parseBody(
      z.object({
        decision: z.enum(DECISIONS),
        comment: optionalText(COMMENT_MAX),
        reservations: z
          .array(z.string().trim().min(1).max(RESERVATION_MAX))
          .max(MAX_RESERVATIONS)
          .default([]),
      }),
      req.body,
    )
    const s = await scope(res)
    const { project, access } = await loadProject(db, s, req.params.projectId)
    if (project.status === 'closed') throw new HttpError(409, 'project_closed')
    const found = await loadGate(project.id, req.params.gateId)
    if (found.status !== 'pending') throw new HttpError(409, 'gate_not_pending')

    const approverIds = await approverIdsOf(found)
    const context = {
      kind: found.kind,
      orgRole: s.orgRole,
      projectRole: isProjectRole(access.projectRole) ? access.projectRole : null,
      userId: s.userId,
      approverIds,
      requestedBy: found.requestedBy,
    }
    if (!canDecide(context)) throw new HttpError(403, 'forbidden')
    const invalid = decisionError(body.decision, body.comment, body.reservations)
    if (invalid) throw new HttpError(400, invalid)
    const reservations = body.decision === 'approve_with_reservations' ? body.reservations : []

    let phase: Phase | null = null
    if (found.phaseId) phase = await loadPhase(project.id, found.phaseId)
    if (body.decision !== 'reject' && phase) {
      const criteria = await db
        .select({ id: schema.phaseCriterion.id, status: schema.phaseCriterion.status })
        .from(schema.phaseCriterion)
        .where(eq(schema.phaseCriterion.phaseId, phase.id))
      const result = evaluatePhaseGate({ criteria })
      if (!result.canValidate) {
        res.status(409).json({ error: 'gate_blocked', blockers: result.blockers })
        return
      }
    }

    // Approving the launch approves the cahier des charges with it (ADR 0008).
    const spec =
      found.kind === 'launch' && body.decision !== 'reject'
        ? await photographSpec(db, project.id, liveDocument)
        : null

    let startedPhaseId: string | null = null
    const outcome = await audited(req, res, s, async (tx) => {
      const [inserted] = await tx
        .insert(schema.validation)
        .values({
          organizationId: s.organizationId,
          projectId: project.id,
          subjectType: 'gate',
          subjectId: found.id,
          approverId: s.userId,
          decision: body.decision,
          comment: body.comment ?? null,
          reservations,
        })
        .onConflictDoNothing()
        .returning()
      if (!inserted) throw new HttpError(409, 'already_decided')

      const decisions = await tx
        .select({
          approverId: schema.validation.approverId,
          decision: schema.validation.decision,
          reservations: schema.validation.reservations,
        })
        .from(schema.validation)
        .where(
          and(eq(schema.validation.subjectType, 'gate'), eq(schema.validation.subjectId, found.id)),
        )
      const deciders = decidingApprovers(context)
      const status = gateOutcome(
        deciders,
        decisions.map((d) => ({ approverId: d.approverId ?? '', decision: d.decision })),
        { anyOne: found.kind === 'launch' || deciders.length === 0 },
      )

      const entries: Entry[] = [
        {
          action: `validation.${validationAction(body.decision)}`,
          targetType: 'project',
          targetId: project.id,
          metadata: {
            gateId: found.id,
            kind: found.kind,
            phaseId: found.phaseId,
            comment: body.comment ?? null,
            reservations,
            selfValidation: isSelfValidation(context),
          },
        },
      ]
      if (status !== 'pending') {
        startedPhaseId = await decide(tx, project, found, phase, status, decisions, s)
        entries.push({
          action: 'gate.decided',
          targetType: 'project',
          targetId: project.id,
          metadata: { gateId: found.id, kind: found.kind, phaseId: found.phaseId, status },
        })
      }
      if (spec && (status === 'approved' || status === 'approved_with_reservations')) {
        const frozen = await freezeAtLaunch(tx, s, project.id, spec, {
          message: found.message,
          requestedBy: found.requestedBy,
          comment: body.comment ?? null,
        })
        if (frozen) {
          entries.push({
            action: 'document.version_approved',
            targetType: 'project',
            targetId: project.id,
            metadata: { versionId: frozen.id, number: frozen.number, gateId: found.id },
          })
        }
      }
      return { result: status, entry: entries }
    })
    notify(s, project.id)
    await announceGate(s, found.id, startedPhaseId)

    if (outcome !== 'pending' && found.requestedBy && found.requestedBy !== s.userId) {
      const [requester] = await db
        .select({ name: schema.user.name, email: schema.user.email })
        .from(schema.user)
        .where(eq(schema.user.id, found.requestedBy))
        .limit(1)
      if (requester) {
        await send([
          {
            template: 'gate-decided',
            to: requester.email,
            data: {
              name: requester.name,
              projectName: project.name,
              subject: gateSubject(found.kind, phase),
              outcome,
              deciderName: sessionOf(res).user.name,
              comment: body.comment ?? null,
              url: projectUrl(project),
            },
          },
        ])
      }
    }
    res.json({ status: outcome })
  })

  /** Where a decided gate takes the project. */
  async function decide(
    tx: Tx,
    project: Project,
    found: Gate,
    phase: Phase | null,
    status: Exclude<GateStatus, 'pending' | 'cancelled'>,
    decisions: { reservations: string[] }[],
    s: Scope,
  ): Promise<string | null> {
    const now = new Date()
    await tx.update(schema.gate).set({ status, decidedAt: now }).where(eq(schema.gate.id, found.id))

    if (status === 'rejected') {
      // "Un refus renvoie la phase en cours"; a launch or an acceptance stays where it was.
      if (phase) {
        await tx
          .update(schema.projectPhase)
          .set({ status: 'in_progress' })
          .where(eq(schema.projectPhase.id, phase.id))
      }
      return null
    }

    let reservationPhaseId: string | null = null
    if (found.kind === 'launch') {
      await tx
        .update(schema.project)
        .set({ status: 'approved' })
        .where(eq(schema.project.id, project.id))
    } else if (found.kind === 'phase' && phase) {
      await tx
        .update(schema.projectPhase)
        .set({ status: 'done', completedAt: now })
        .where(eq(schema.projectPhase.id, phase.id))
      const [next] = await tx
        .select({ id: schema.projectPhase.id })
        .from(schema.projectPhase)
        .where(
          and(
            eq(schema.projectPhase.projectId, project.id),
            sql`${schema.projectPhase.position} > ${phase.position}`,
          ),
        )
        .orderBy(asc(schema.projectPhase.position))
        .limit(1)
      if (next) {
        await tx
          .update(schema.projectPhase)
          .set({ status: 'in_progress', startedAt: now })
          .where(eq(schema.projectPhase.id, next.id))
        reservationPhaseId = next.id
      } else {
        // The last phase is done: the project goes to acceptance.
        await tx
          .update(schema.project)
          .set({ status: 'acceptance' })
          .where(eq(schema.project.id, project.id))
      }
    }

    // "Valider avec réserves" creates the tasks that lift them, in the next phase.
    const labels = decisions.flatMap((d) => d.reservations)
    await insertTasks(
      tx,
      project,
      labels.map((label, index) => ({
        phaseId: reservationPhaseId,
        title: label,
        labels: [RESERVATION_LABEL],
        rank: index,
        sourceGateId: found.id,
        createdBy: s.userId,
      })),
    )
    // For a phase, the next one, just opened.
    return reservationPhaseId
  }

  /**
   * The project starts and its first phase opens: once its launch is approved, or
   * straight from the draft when the organization does not ask for that approval.
   */
  router.post('/:projectId/start', async (req, res) => {
    const s = await scope(res)
    const { project } = await loadEditableProject(db, s, req.params.projectId)
    const settings = await validationSettings(db, s.organizationId)
    if (!canStart(project.status, settings)) throw new HttpError(409, 'not_approved')
    if (project.status === 'draft') {
      // A launch request made before the setting changed: withdraw it first.
      const [pending] = await db
        .select({ id: schema.gate.id })
        .from(schema.gate)
        .where(and(eq(schema.gate.projectId, project.id), eq(schema.gate.status, 'pending')))
        .limit(1)
      if (pending) throw new HttpError(409, 'gate_pending')
    }
    const [first] = await db
      .select({ id: schema.projectPhase.id })
      .from(schema.projectPhase)
      .where(eq(schema.projectPhase.projectId, project.id))
      .orderBy(asc(schema.projectPhase.position))
      .limit(1)
    if (!first) throw new HttpError(409, 'no_phases')
    await audited(req, res, s, async (tx) => {
      await tx
        .update(schema.project)
        .set({ status: 'in_progress' })
        .where(eq(schema.project.id, project.id))
      await tx
        .update(schema.projectPhase)
        .set({ status: 'in_progress', startedAt: new Date() })
        .where(eq(schema.projectPhase.id, first.id))
      return {
        result: undefined,
        entry: {
          action: 'project.started',
          targetType: 'project',
          targetId: project.id,
          // Started without a launch approval when the organization does not ask for one.
          metadata: { launchApproved: project.status === 'approved' },
        },
      }
    })
    notify(s, project.id)
    await announce({ type: 'phase-started', organizationId: s.organizationId, phaseId: first.id })
    res.status(204).end()
  })

  /** After an approved acceptance, the manager closes the project: archived, read-only. */
  router.post('/:projectId/close', async (req, res) => {
    const s = await scope(res)
    const { project } = await loadEditableProject(db, s, req.params.projectId)
    if (project.status !== 'acceptance') throw new HttpError(409, 'not_accepted')
    const [acceptance] = await db
      .select({ status: schema.gate.status })
      .from(schema.gate)
      .where(and(eq(schema.gate.projectId, project.id), eq(schema.gate.kind, 'acceptance')))
      .orderBy(desc(schema.gate.createdAt))
      .limit(1)
    if (!acceptance || !isApproved(acceptance.status)) throw new HttpError(409, 'not_accepted')
    await audited(req, res, s, async (tx) => {
      await tx
        .update(schema.project)
        .set({ status: 'closed', closedAt: new Date() })
        .where(eq(schema.project.id, project.id))
      return {
        result: undefined,
        entry: { action: 'project.closed', targetType: 'project', targetId: project.id },
      }
    })
    notify(s, project.id)
    await announce({
      type: 'project-closed',
      organizationId: s.organizationId,
      projectId: project.id,
    })
    res.status(204).end()
  })

  /** A reservation is lifted: its task is done. */
  router.post('/:projectId/reservations/:reservationId/lift', async (req, res) => {
    const s = await scope(res)
    const { project } = await loadEditableProject(db, s, req.params.projectId)
    const [updated] = await db
      .update(schema.task)
      .set({ status: 'done', completedAt: new Date() })
      .where(
        and(
          eq(schema.task.id, req.params.reservationId),
          eq(schema.task.projectId, project.id),
          isNotNull(schema.task.sourceGateId),
        ),
      )
      .returning()
    if (!updated) throw new HttpError(404, 'not_found')
    notify(s, project.id)
    res.json(updated)
  })
}

function validationAction(decision: Decision) {
  return decision === 'approve'
    ? ('approved' as const)
    : decision === 'reject'
      ? ('rejected' as const)
      : ('approved_with_reservations' as const)
}

/**
 * Requests awaiting the caller's decision, across the organization's projects
 * ("Ce qui m'attend", "À décider"): pending, decided by the caller under the
 * same rules as POST …/decisions, and not yet decided by them. Oldest first.
 */
export async function awaitingGates(db: Database, s: Scope) {
  const pending = await db
    .select({
      id: schema.gate.id,
      kind: schema.gate.kind,
      phaseId: schema.gate.phaseId,
      message: schema.gate.message,
      createdAt: schema.gate.createdAt,
      requesterName: schema.user.name,
      requestedBy: schema.gate.requestedBy,
      projectId: schema.project.id,
      projectName: schema.project.name,
      projectIcon: schema.project.icon,
    })
    .from(schema.gate)
    .innerJoin(schema.project, eq(schema.project.id, schema.gate.projectId))
    .leftJoin(schema.user, eq(schema.user.id, schema.gate.requestedBy))
    .where(
      and(
        eq(schema.gate.organizationId, s.organizationId),
        eq(schema.gate.status, 'pending'),
        isNull(schema.project.deletedAt),
      ),
    )
    .orderBy(asc(schema.gate.createdAt))
  if (pending.length === 0) return []

  const projectIds = [...new Set(pending.map((g) => g.projectId))]
  const gateIds = pending.map((g) => g.id)
  const [members, approvers, decided, phases, criteria] = await Promise.all([
    db
      .select({
        projectId: schema.projectMember.projectId,
        userId: schema.projectMember.userId,
        role: schema.projectMember.role,
      })
      .from(schema.projectMember)
      .where(inArray(schema.projectMember.projectId, projectIds)),
    db
      .select({ phaseId: schema.phaseApprover.phaseId, userId: schema.phaseApprover.userId })
      .from(schema.phaseApprover)
      .where(inArray(schema.phaseApprover.projectId, projectIds)),
    db
      .select({ gateId: schema.validation.subjectId })
      .from(schema.validation)
      .where(
        and(
          eq(schema.validation.subjectType, 'gate'),
          eq(schema.validation.approverId, s.userId),
          inArray(schema.validation.subjectId, gateIds),
        ),
      ),
    db
      .select({
        id: schema.projectPhase.id,
        projectId: schema.projectPhase.projectId,
        position: schema.projectPhase.position,
        name: schema.projectPhase.name,
      })
      .from(schema.projectPhase)
      .where(inArray(schema.projectPhase.projectId, projectIds))
      .orderBy(asc(schema.projectPhase.position)),
    db
      .select({ phaseId: schema.phaseCriterion.phaseId, status: schema.phaseCriterion.status })
      .from(schema.phaseCriterion)
      .where(inArray(schema.phaseCriterion.projectId, projectIds)),
  ])

  return pending
    .filter((g) => {
      if (decided.some((d) => d.gateId === g.id)) return false
      const projectRole = members.find(
        (m) => m.projectId === g.projectId && m.userId === s.userId,
      )?.role
      const role = isProjectRole(projectRole) ? projectRole : null
      if (!canViewProject({ orgRole: s.orgRole, projectRole: role })) return false
      const approverIds =
        g.kind === 'phase'
          ? approvers.filter((a) => a.phaseId === g.phaseId).map((a) => a.userId)
          : g.kind === 'acceptance'
            ? members
                .filter((m) => m.projectId === g.projectId && m.role === 'approver')
                .map((m) => m.userId)
            : []
      return canDecide({
        kind: g.kind,
        orgRole: s.orgRole,
        projectRole: role,
        userId: s.userId,
        approverIds,
        requestedBy: g.requestedBy,
      })
    })
    .map(({ requestedBy: _, ...g }) => {
      const projectPhases = phases.filter((p) => p.projectId === g.projectId)
      const index = projectPhases.findIndex((p) => p.id === g.phaseId)
      const phaseCriteria = criteria.filter((c) => c.phaseId === g.phaseId)
      return {
        ...g,
        phaseName: projectPhases[index]?.name ?? null,
        nextPhaseName: index >= 0 ? (projectPhases[index + 1]?.name ?? null) : null,
        criteria: {
          total: phaseCriteria.length,
          done: phaseCriteria.filter((c) => c.status !== 'unchecked').length,
        },
      }
    })
}
