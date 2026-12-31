import { DEFAULT_FILE_MAX_MB } from '@repo/core'
import type { Scanner } from '@repo/storage'
import { registerCalendar } from './calendar'
import { registerExportRoutes } from './export'
import { registerFileRoutes } from './files'
import { registerHome } from './home'
import {
  canBeApprover,
  guestFolderIds,
  seesAllFiles,
  canCreateProject,
  CRITERION_LABEL_MAX,
  MAX_CRITERIA,
  canReorderPhases,
  canEditProject,
  canUndoCreation,
  canSeeAllProjects,
  hasProjectManager,
  isDateRange,
  isIsoDate,
  isReorder,
  MAX_PHASES,
  PHASE_NAME_MAX,
  PROJECT_CODE_PATTERN,
  PROJECT_COVER_COUNT,
  PROJECT_MODULES,
  PROJECT_NAME_MAX,
  PROJECT_ROLES,
  type ProjectAccess,
  type ProjectRole,
  suggestProjectCode,
  trashPurgeDate,
} from '@repo/core'
import { schema, type Database, type StorageResolver } from '@repo/db'
import type { EmailJob, SlackJob } from '@repo/queue'
import { and, asc, desc, eq, isNotNull, isNull, sql, count } from 'drizzle-orm'
import { Router, type Response } from 'express'
import { z } from 'zod'
import type { AuditLogger } from '../audit'
import { createAudited } from '../http/audited'
import { validationSettings } from '../http/settings'
import { awaitingGates, gateDetails, registerGateRoutes } from './project-gates'
import { registerDocumentRoutes } from './documents'
import { registerMeetingRoutes } from './meetings'
import { assignedTasks, doneThisWeek, registerTaskRoutes } from './tasks'
import { awaitingVersions, type LiveReader } from '../http/spec-versions'
import { HttpError, parseBody } from '../http/errors'
import {
  loadEditableProject,
  loadProject,
  organizationMembers,
  scopeOf,
  type Scope,
} from '../http/projects'
import { sessionOf } from '../http/session'
import type { SlackGateway } from '../slack/gateway'

/** Pushes a change to the organization's open tabs (realtime.ts); they refetch what they may see. */
export type Publish = (organizationId: string, message: Record<string, unknown>) => void

const date = z.string().refine(isIsoDate).nullable()
/** Optional free text: blank becomes null. */
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || null)
    .nullable()

const projectFields = z.object({
  name: z.string().trim().min(1).max(PROJECT_NAME_MAX),
  code: z.string().trim().toUpperCase().regex(PROJECT_CODE_PATTERN),
  cover: z
    .number()
    .int()
    .min(0)
    .max(PROJECT_COVER_COUNT - 1),
  client: text(PROJECT_NAME_MAX),
  objective: text(2000),
  startDate: date,
  endDate: date,
  modules: z.array(z.enum(PROJECT_MODULES)).max(PROJECT_MODULES.length),
})

const phaseFields = z.object({
  name: z.string().trim().min(1).max(PHASE_NAME_MAX),
  startDate: date,
  endDate: date,
  ownerId: z.string().min(1).nullable(),
})

const memberFields = z.object({ userId: z.string().min(1), role: z.enum(PROJECT_ROLES) })

const createBody = projectFields.partial({ client: true, objective: true, code: true }).extend({
  cover: projectFields.shape.cover.default(0),
  /** The built-in template the creation screen started from; kept for "Pour bien démarrer". */
  template: z.string().trim().max(40).nullable().optional(),
  startDate: date.optional(),
  endDate: date.optional(),
  modules: projectFields.shape.modules.default([]),
  phases: z
    .array(
      phaseFields.partial({ startDate: true, endDate: true, ownerId: true }).extend({
        /** Exit criteria, from the template or typed on the creation screen. */
        criteria: z
          .array(z.string().trim().min(1).max(CRITERION_LABEL_MAX))
          .max(MAX_CRITERIA)
          .default([]),
        /** Approvers of the phase: approvers or project managers of the team (ADR 0004). */
        approverIds: z.array(z.string().min(1)).max(20).default([]),
      }),
    )
    .max(MAX_PHASES)
    .default([]),
  members: z.array(memberFields).max(500).default([]),
})

/** Project roles in the order a team is listed. */
const ROLE_ORDER = sql`array_position(array['project_manager','approver','contributor','guest'], ${schema.projectMember.role})`

/** Postgres unique violation: here, a code another project of the organization already has. */
function isCodeTaken(error: unknown) {
  const cause = (error as { cause?: { code?: string; constraint_name?: string } }).cause ?? error
  const pg = cause as { code?: string; constraint_name?: string }
  return pg.code === '23505' && pg.constraint_name === 'project_organization_id_code_idx'
}

function checkDates(start: string | null | undefined, end: string | null | undefined) {
  if (!isDateRange(start, end)) throw new HttpError(400, 'invalid_dates')
}

/** Projects, their phases and their team. Behind requireSession (app.ts). */
export function projectsRouter({
  db,
  audit,
  publish = () => {},
  enqueueEmail = async () => {},
  enqueueSlack = async () => {},
  slack,
  appUrl = '',
  liveDocument,
  storages,
  scanner,
  fileMaxBytes = DEFAULT_FILE_MAX_MB * 1024 * 1024,
}: {
  db: Database
  audit: AuditLogger
  publish?: Publish
  enqueueEmail?: (job: EmailJob) => Promise<void>
  enqueueSlack?: (job: SlackJob) => Promise<void>
  /** The Slack connector, when mounted: the minutes can go to a channel. */
  slack?: { gateway: SlackGateway; serverSecret: string }
  appUrl?: string
  liveDocument?: LiveReader
  /** Where each organization's files live; without it, the file routes are not mounted. */
  storages?: StorageResolver
  /** The antivirus; without it, no file routes either (nothing goes in unchecked). */
  scanner?: Scanner
  fileMaxBytes?: number
}) {
  const router = Router()

  // The file routes act on the storage of the request's organization (`storages.current`).
  if (storages) {
    router.use((_req, res, next) => {
      const organizationId = sessionOf(res).session.activeOrganizationId
      if (!organizationId) return next()
      storages.runIn(organizationId, next)
    })
  }

  async function scope(res: Response) {
    return scopeOf(db, sessionOf(res))
  }

  const audited = createAudited(db, audit)

  /** Tells the organization's open tabs that a project changed; they refetch what they may see. */
  function notify(s: Scope, projectId: string) {
    publish(s.organizationId, { type: 'project.changed', projectId })
  }

  /** Full view of a project: details, phases in order and team. */
  async function detail(project: typeof schema.project.$inferSelect, access: ProjectAccess) {
    const [phases, members, gates, settings] = await Promise.all([
      db
        .select({
          id: schema.projectPhase.id,
          position: schema.projectPhase.position,
          name: schema.projectPhase.name,
          ownerId: schema.projectPhase.ownerId,
          status: schema.projectPhase.status,
          startDate: schema.projectPhase.startDate,
          endDate: schema.projectPhase.endDate,
          startedAt: schema.projectPhase.startedAt,
          completedAt: schema.projectPhase.completedAt,
        })
        .from(schema.projectPhase)
        .where(eq(schema.projectPhase.projectId, project.id))
        .orderBy(asc(schema.projectPhase.position)),
      db
        .select({
          userId: schema.projectMember.userId,
          role: schema.projectMember.role,
          name: schema.user.name,
          email: schema.user.email,
          image: schema.user.image,
        })
        .from(schema.projectMember)
        .innerJoin(schema.user, eq(schema.user.id, schema.projectMember.userId))
        .where(eq(schema.projectMember.projectId, project.id))
        .orderBy(ROLE_ORDER, asc(schema.user.name)),
      gateDetails(db, project.id),
      validationSettings(db, project.organizationId),
    ])
    // A proof file a guest may not open is not named to them (outside Livrables).
    const guestFolders = seesAllFiles(access)
      ? null
      : guestFolderIds(
          await db
            .select()
            .from(schema.projectFolder)
            .where(eq(schema.projectFolder.projectId, project.id)),
        )
    const evidenceFile = (c: (typeof gates.criteria)[number]) =>
      c.evidenceFileId &&
      c.evidenceFileName &&
      (!guestFolders || (c.evidenceFolderId !== null && guestFolders.has(c.evidenceFolderId)))
        ? { id: c.evidenceFileId, name: c.evidenceFileName, folderId: c.evidenceFolderId }
        : null
    return {
      id: project.id,
      name: project.name,
      code: project.code,
      cover: project.cover,
      template: project.template,
      client: project.client,
      objective: project.objective,
      status: project.status,
      startDate: project.startDate,
      endDate: project.endDate,
      modules: project.modules,
      createdAt: project.createdAt,
      createdBy: project.createdBy,
      updatedAt: project.updatedAt,
      closedAt: project.closedAt,
      /** The organization asks the direction to approve each launch (ADR 0004). */
      launchApproval: settings.launchApproval,
      myRole: access.projectRole,
      phases: phases.map((phase) => ({
        ...phase,
        criteria: gates.criteria
          .filter((c) => c.phaseId === phase.id)
          .map((c) => {
            const {
              phaseId: _phase,
              evidenceFileId: _id,
              evidenceFileName: _name,
              evidenceFolderId: _folder,
              ...rest
            } = c
            return { ...rest, evidenceFile: evidenceFile(c) }
          }),
        approverIds: gates.approvers.filter((a) => a.phaseId === phase.id).map((a) => a.userId),
      })),
      members,
      gates: gates.gates,
      reservations: gates.reservations,
    }
  }

  async function teamRoles(projectId: string) {
    return db
      .select({ userId: schema.projectMember.userId, role: schema.projectMember.role })
      .from(schema.projectMember)
      .where(eq(schema.projectMember.projectId, projectId))
  }

  async function checkOwner(projectId: string, ownerId: string | null | undefined) {
    if (!ownerId) return
    const team = await teamRoles(projectId)
    if (!team.some((member) => member.userId === ownerId)) {
      throw new HttpError(400, 'owner_not_in_project')
    }
  }

  async function loadPhase(projectId: string, phaseId: string) {
    const [phase] = await db
      .select()
      .from(schema.projectPhase)
      .where(and(eq(schema.projectPhase.id, phaseId), eq(schema.projectPhase.projectId, projectId)))
      .limit(1)
    if (!phase) throw new HttpError(404, 'not_found')
    return phase
  }

  // Projects

  router.get('/', async (_req, res) => {
    const s = await scope(res)
    const mine = and(
      eq(schema.projectMember.projectId, schema.project.id),
      eq(schema.projectMember.userId, s.userId),
    )
    const query = db
      .select({
        id: schema.project.id,
        name: schema.project.name,
        code: schema.project.code,
        cover: schema.project.cover,
        client: schema.project.client,
        status: schema.project.status,
        startDate: schema.project.startDate,
        endDate: schema.project.endDate,
        updatedAt: schema.project.updatedAt,
        myRole: schema.projectMember.role,
      })
      .from(schema.project)
    // What a role does not see is not sent: without the "all projects" right, only the caller's.
    const rows = await (
      canSeeAllProjects(s.orgRole)
        ? query.leftJoin(schema.projectMember, mine)
        : query.innerJoin(schema.projectMember, mine)
    )
      .where(
        and(eq(schema.project.organizationId, s.organizationId), isNull(schema.project.deletedAt)),
      )
      .orderBy(desc(schema.project.updatedAt))
    const progress = await db
      .select({
        projectId: schema.projectPhase.projectId,
        total: count(),
        done: count(sql`case when ${schema.projectPhase.status} = 'done' then 1 end`),
      })
      .from(schema.projectPhase)
      .where(eq(schema.projectPhase.organizationId, s.organizationId))
      .groupBy(schema.projectPhase.projectId)
    const phasesOf = new Map(progress.map(({ projectId, ...phases }) => [projectId, phases]))
    res.json({
      projects: rows.map((row) => ({
        ...row,
        phases: phasesOf.get(row.id) ?? { total: 0, done: 0 },
      })),
    })
  })

  // Trash: what was deleted, restorable until it is purged (TRASH_RETENTION_DAYS).

  /** The projects in the trash the caller may restore: all for an admin, else those they manage. */
  router.get('/trash', async (_req, res) => {
    const s = await scope(res)
    const deleter = sql<
      string | null
    >`(select ${schema.user.name} from ${schema.user} where ${schema.user.id} = ${schema.project.deletedBy})`
    const rows = await db
      .select({
        id: schema.project.id,
        name: schema.project.name,
        code: schema.project.code,
        client: schema.project.client,
        deletedAt: schema.project.deletedAt,
        deletedByName: deleter,
        myRole: schema.projectMember.role,
      })
      .from(schema.project)
      .leftJoin(
        schema.projectMember,
        and(
          eq(schema.projectMember.projectId, schema.project.id),
          eq(schema.projectMember.userId, s.userId),
        ),
      )
      .where(
        and(
          eq(schema.project.organizationId, s.organizationId),
          isNotNull(schema.project.deletedAt),
        ),
      )
      .orderBy(desc(schema.project.deletedAt))
    res.json({
      projects: rows
        .filter((row) => canEditProject({ orgRole: s.orgRole, projectRole: row.myRole ?? null }))
        .map(({ myRole: _, deletedAt, ...row }) => ({
          ...row,
          deletedAt,
          purgeAt: deletedAt ? trashPurgeDate(deletedAt) : null,
        })),
    })
  })

  registerCalendar(router, { db, scope })
  registerHome(router, { db, scope })

  /** The caller's open tasks, across projects ("Mes tâches"). */
  router.get('/assigned-tasks', async (_req, res) => {
    const s = await scope(res)
    const [tasks, done] = await Promise.all([assignedTasks(db, s), doneThisWeek(db, s)])
    res.json({ tasks, doneThisWeek: done })
  })

  /** Requests awaiting the caller's decision, across projects ("Ce qui m'attend"). */
  router.get('/awaiting', async (_req, res) => {
    const s = await scope(res)
    const [gates, versions] = await Promise.all([awaitingGates(db, s), awaitingVersions(db, s)])
    res.json({
      gates: [...gates, ...versions].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
    })
  })

  router.post('/', async (req, res) => {
    const body = parseBody(createBody, req.body)
    const s = await scope(res)
    if (!canCreateProject(s.orgRole)) throw new HttpError(403, 'forbidden')
    checkDates(body.startDate, body.endDate)
    for (const phase of body.phases) checkDates(phase.startDate, phase.endDate)

    // The team: as given, plus the creator, who manages the project unless someone else does.
    const team = new Map<string, ProjectRole>()
    for (const member of body.members) {
      if (team.has(member.userId)) throw new HttpError(400, 'duplicate_member')
      team.set(member.userId, member.role)
    }
    if (!team.has(s.userId)) {
      team.set(s.userId, hasProjectManager([...team.values()]) ? 'contributor' : 'project_manager')
    }
    if (!hasProjectManager([...team.values()])) throw new HttpError(400, 'project_manager_required')
    const members = await organizationMembers(db, s.organizationId)
    if ([...team.keys()].some((userId) => !members.has(userId))) {
      throw new HttpError(400, 'not_organization_member')
    }
    if (body.phases.some((phase) => phase.ownerId && !team.has(phase.ownerId))) {
      throw new HttpError(400, 'owner_not_in_project')
    }
    if (
      body.phases.some((phase) =>
        phase.approverIds.some((userId) => !canBeApprover(team.get(userId) ?? null)),
      )
    ) {
      throw new HttpError(400, 'approver_not_eligible')
    }

    // Without a code, one is proposed from the name, free in the organization.
    const code =
      body.code ??
      suggestProjectCode(
        body.name,
        (
          await db
            .select({ code: schema.project.code })
            .from(schema.project)
            .where(eq(schema.project.organizationId, s.organizationId))
        ).map((row) => row.code),
      )

    const project = await audited(req, res, s, async (tx) => {
      const [created] = await tx
        .insert(schema.project)
        .values({
          organizationId: s.organizationId,
          name: body.name,
          code,
          cover: body.cover,
          template: body.template ?? null,
          client: body.client ?? null,
          objective: body.objective ?? null,
          startDate: body.startDate ?? null,
          endDate: body.endDate ?? null,
          modules: [...new Set(body.modules)],
          createdBy: s.userId,
        })
        .returning()
      if (!created) throw new Error('project insert returned nothing')
      await tx.insert(schema.projectMember).values(
        [...team].map(([userId, role]) => ({
          projectId: created.id,
          organizationId: s.organizationId,
          userId,
          role,
          addedBy: s.userId,
        })),
      )
      if (body.phases.length > 0) {
        const phases = await tx
          .insert(schema.projectPhase)
          .values(
            body.phases.map((phase, position) => ({
              projectId: created.id,
              organizationId: s.organizationId,
              position,
              name: phase.name,
              ownerId: phase.ownerId ?? null,
              startDate: phase.startDate ?? null,
              endDate: phase.endDate ?? null,
            })),
          )
          .returning({ id: schema.projectPhase.id, position: schema.projectPhase.position })
        const idAt = (position: number) => phases.find((p) => p.position === position)?.id ?? ''
        const owners = { organizationId: s.organizationId, projectId: created.id }
        const criteria = body.phases.flatMap((phase, position) =>
          phase.criteria.map((label, index) => ({
            ...owners,
            phaseId: idAt(position),
            position: index,
            label,
          })),
        )
        if (criteria.length > 0) await tx.insert(schema.phaseCriterion).values(criteria)
        const approvers = body.phases.flatMap((phase, position) =>
          [...new Set(phase.approverIds)].map((userId) => ({
            ...owners,
            phaseId: idAt(position),
            userId,
          })),
        )
        if (approvers.length > 0) await tx.insert(schema.phaseApprover).values(approvers)
      }
      return {
        result: created,
        entry: {
          action: 'project.created',
          targetType: 'project',
          targetId: created.id,
          metadata: { name: created.name, phases: body.phases.length, members: team.size },
        },
      }
    }).catch((error: unknown) => {
      if (isCodeTaken(error)) throw new HttpError(409, 'code_taken')
      throw error
    })
    notify(s, project.id)
    const { access } = await loadProject(db, s, project.id)
    res.status(201).json(await detail(project, access))
  })

  router.get('/:projectId', async (req, res) => {
    const s = await scope(res)
    const { project, access } = await loadProject(db, s, req.params.projectId)
    res.json(await detail(project, access))
  })

  router.patch('/:projectId', async (req, res) => {
    const body = parseBody(projectFields.partial(), req.body)
    const s = await scope(res)
    const { project, access } = await loadEditableProject(db, s, req.params.projectId)
    checkDates(
      body.startDate === undefined ? project.startDate : body.startDate,
      body.endDate === undefined ? project.endDate : body.endDate,
    )
    const changes = {
      ...body,
      ...(body.modules && { modules: [...new Set(body.modules)] }),
    }
    if (Object.keys(changes).length === 0) {
      res.json(await detail(project, access))
      return
    }
    const before = Object.fromEntries(
      Object.keys(changes).map((key) => [key, project[key as keyof typeof changes]]),
    )
    const updated = await audited(req, res, s, async (tx) => {
      const [row] = await tx
        .update(schema.project)
        .set(changes)
        .where(eq(schema.project.id, project.id))
        .returning()
      if (!row) throw new HttpError(404, 'not_found')
      return {
        result: row,
        entry: {
          action: 'project.updated',
          targetType: 'project',
          targetId: project.id,
          metadata: { before, after: changes },
        },
      }
    }).catch((error: unknown) => {
      if (isCodeTaken(error)) throw new HttpError(409, 'code_taken')
      throw error
    })
    notify(s, project.id)
    res.json(await detail(updated, access))
  })

  // "Annuler" in the toast after a creation: only its author, only for a few minutes.
  router.delete('/:projectId', async (req, res) => {
    const s = await scope(res)
    const { project } = await loadProject(db, s, req.params.projectId)
    if (!canUndoCreation(project, s.userId)) throw new HttpError(409, 'undo_expired')
    await audited(req, res, s, async (tx) => {
      await tx.delete(schema.project).where(eq(schema.project.id, project.id))
      return {
        result: undefined,
        entry: {
          action: 'project.creation_undone',
          targetType: 'project',
          targetId: project.id,
          metadata: { name: project.name, code: project.code },
        },
      }
    })
    notify(s, project.id)
    res.status(204).end()
  })

  /** "Mettre à la corbeille": hidden everywhere at once, restorable for TRASH_RETENTION_DAYS. */
  router.post('/:projectId/trash', async (req, res) => {
    const s = await scope(res)
    const { project, access } = await loadProject(db, s, req.params.projectId)
    // A closed project can go to the trash too: closing is not a lock against deletion.
    if (!canEditProject(access)) throw new HttpError(403, 'forbidden')
    await audited(req, res, s, async (tx) => {
      await tx
        .update(schema.project)
        .set({ deletedAt: new Date(), deletedBy: s.userId })
        .where(eq(schema.project.id, project.id))
      return {
        result: undefined,
        entry: {
          action: 'project.trashed',
          targetType: 'project',
          targetId: project.id,
          metadata: { name: project.name, code: project.code },
        },
      }
    })
    notify(s, project.id)
    res.status(204).end()
  })

  router.post('/:projectId/restore', async (req, res) => {
    const s = await scope(res)
    const { project, access } = await loadProject(db, s, req.params.projectId, { trashed: true })
    if (!canEditProject(access)) throw new HttpError(403, 'forbidden')
    await audited(req, res, s, async (tx) => {
      await tx
        .update(schema.project)
        .set({ deletedAt: null, deletedBy: null })
        .where(eq(schema.project.id, project.id))
      return {
        result: undefined,
        entry: {
          action: 'project.restored',
          targetType: 'project',
          targetId: project.id,
          metadata: { name: project.name, code: project.code },
        },
      }
    })
    notify(s, project.id)
    res.status(204).end()
  })

  // Phases

  router.post('/:projectId/phases', async (req, res) => {
    const body = parseBody(
      phaseFields.partial({ startDate: true, endDate: true, ownerId: true }),
      req.body,
    )
    const s = await scope(res)
    const { project } = await loadEditableProject(db, s, req.params.projectId)
    checkDates(body.startDate, body.endDate)
    await checkOwner(project.id, body.ownerId)

    const [{ total } = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(schema.projectPhase)
      .where(eq(schema.projectPhase.projectId, project.id))
    if (total >= MAX_PHASES) throw new HttpError(409, 'too_many_phases')
    const [phase] = await db
      .insert(schema.projectPhase)
      .values({
        projectId: project.id,
        organizationId: s.organizationId,
        position: total,
        name: body.name,
        ownerId: body.ownerId ?? null,
        startDate: body.startDate ?? null,
        endDate: body.endDate ?? null,
      })
      .returning()
    notify(s, project.id)
    res.status(201).json(phase)
  })

  router.patch('/:projectId/phases/:phaseId', async (req, res) => {
    const body = parseBody(phaseFields.partial(), req.body)
    const s = await scope(res)
    const { project } = await loadEditableProject(db, s, req.params.projectId)
    const phase = await loadPhase(project.id, req.params.phaseId)
    checkDates(
      body.startDate === undefined ? phase.startDate : body.startDate,
      body.endDate === undefined ? phase.endDate : body.endDate,
    )
    await checkOwner(project.id, body.ownerId)
    const [updated] =
      Object.keys(body).length === 0
        ? [phase]
        : await db
            .update(schema.projectPhase)
            .set(body)
            .where(eq(schema.projectPhase.id, phase.id))
            .returning()
    notify(s, project.id)
    res.json(updated)
  })

  router.delete('/:projectId/phases/:phaseId', async (req, res) => {
    const s = await scope(res)
    const { project } = await loadEditableProject(db, s, req.params.projectId)
    const phase = await loadPhase(project.id, req.params.phaseId)
    // A started phase is part of the project's history: it stays.
    if (phase.status !== 'upcoming') throw new HttpError(409, 'phase_locked')
    await audited(req, res, s, async (tx) => {
      await tx.delete(schema.projectPhase).where(eq(schema.projectPhase.id, phase.id))
      // Close the gap: positions stay 0, 1, 2…
      await tx
        .update(schema.projectPhase)
        .set({ position: sql`${schema.projectPhase.position} - 1` })
        .where(
          and(
            eq(schema.projectPhase.projectId, project.id),
            sql`${schema.projectPhase.position} > ${phase.position}`,
          ),
        )
      return {
        result: undefined,
        entry: {
          action: 'phase.deleted',
          targetType: 'phase',
          targetId: phase.id,
          metadata: { projectId: project.id, name: phase.name, position: phase.position },
        },
      }
    })
    notify(s, project.id)
    res.status(204).end()
  })

  router.put('/:projectId/phases/order', async (req, res) => {
    const body = parseBody(z.object({ ids: z.array(z.string()).max(MAX_PHASES) }), req.body)
    const s = await scope(res)
    const { project } = await loadEditableProject(db, s, req.params.projectId)
    const current = await db
      .select({ id: schema.projectPhase.id, status: schema.projectPhase.status })
      .from(schema.projectPhase)
      .where(eq(schema.projectPhase.projectId, project.id))
      .orderBy(asc(schema.projectPhase.position))
    if (
      !isReorder(
        current.map((phase) => phase.id),
        body.ids,
      ) ||
      !canReorderPhases(current, body.ids)
    ) {
      throw new HttpError(400, 'invalid_order')
    }
    await db.transaction(async (tx) => {
      for (const [position, id] of body.ids.entries()) {
        await tx.update(schema.projectPhase).set({ position }).where(eq(schema.projectPhase.id, id))
      }
    })
    notify(s, project.id)
    res.status(204).end()
  })

  // Team

  router.post('/:projectId/members', async (req, res) => {
    const body = parseBody(memberFields, req.body)
    const s = await scope(res)
    const { project } = await loadEditableProject(db, s, req.params.projectId)
    if (!(await organizationMembers(db, s.organizationId)).has(body.userId)) {
      throw new HttpError(400, 'not_organization_member')
    }
    const added = await audited(req, res, s, async (tx) => {
      const [row] = await tx
        .insert(schema.projectMember)
        .values({
          projectId: project.id,
          organizationId: s.organizationId,
          userId: body.userId,
          role: body.role,
          addedBy: s.userId,
        })
        .onConflictDoNothing()
        .returning()
      if (!row) throw new HttpError(409, 'already_member')
      return {
        result: row,
        entry: {
          action: 'project.member_added',
          targetType: 'project',
          targetId: project.id,
          metadata: { userId: body.userId, role: body.role },
        },
      }
    })
    notify(s, project.id)
    res.status(201).json({ userId: added.userId, role: added.role })
  })

  router.patch('/:projectId/members/:userId', async (req, res) => {
    const body = parseBody(memberFields.pick({ role: true }), req.body)
    const s = await scope(res)
    const { project } = await loadEditableProject(db, s, req.params.projectId)
    const team = await teamRoles(project.id)
    const member = team.find((m) => m.userId === req.params.userId)
    if (!member) throw new HttpError(404, 'not_found')
    if (member.role === body.role) {
      res.json({ userId: member.userId, role: member.role })
      return
    }
    const after = team.map((m) => (m.userId === member.userId ? body.role : m.role))
    if (!hasProjectManager(after)) throw new HttpError(409, 'project_manager_required')
    await audited(req, res, s, async (tx) => {
      // No longer someone who validates: off the phases they approved.
      if (!canBeApprover(body.role)) {
        await tx
          .delete(schema.phaseApprover)
          .where(
            and(
              eq(schema.phaseApprover.projectId, project.id),
              eq(schema.phaseApprover.userId, member.userId),
            ),
          )
      }
      await tx
        .update(schema.projectMember)
        .set({ role: body.role })
        .where(
          and(
            eq(schema.projectMember.projectId, project.id),
            eq(schema.projectMember.userId, member.userId),
          ),
        )
      return {
        result: undefined,
        entry: {
          action: 'project.member_role_changed',
          targetType: 'project',
          targetId: project.id,
          metadata: { userId: member.userId, before: member.role, after: body.role },
        },
      }
    })
    notify(s, project.id)
    res.json({ userId: member.userId, role: body.role })
  })

  router.delete('/:projectId/members/:userId', async (req, res) => {
    const s = await scope(res)
    const { project } = await loadEditableProject(db, s, req.params.projectId)
    const team = await teamRoles(project.id)
    const member = team.find((m) => m.userId === req.params.userId)
    if (!member) throw new HttpError(404, 'not_found')
    const after = team.filter((m) => m.userId !== member.userId).map((m) => m.role)
    if (!hasProjectManager(after)) throw new HttpError(409, 'project_manager_required')
    await audited(req, res, s, async (tx) => {
      await tx
        .delete(schema.projectMember)
        .where(
          and(
            eq(schema.projectMember.projectId, project.id),
            eq(schema.projectMember.userId, member.userId),
          ),
        )
      await tx
        .delete(schema.phaseApprover)
        .where(
          and(
            eq(schema.phaseApprover.projectId, project.id),
            eq(schema.phaseApprover.userId, member.userId),
          ),
        )
      // A phase owner must be on the project.
      await tx
        .update(schema.projectPhase)
        .set({ ownerId: null })
        .where(
          and(
            eq(schema.projectPhase.projectId, project.id),
            eq(schema.projectPhase.ownerId, member.userId),
          ),
        )
      return {
        result: undefined,
        entry: {
          action: 'project.member_removed',
          targetType: 'project',
          targetId: project.id,
          metadata: { userId: member.userId, role: member.role },
        },
      }
    })
    notify(s, project.id)
    res.status(204).end()
  })

  registerGateRoutes(router, {
    db,
    scope,
    audited,
    notify,
    enqueueEmail,
    enqueueSlack,
    appUrl,
    liveDocument,
  })
  registerTaskRoutes(router, { db, scope, audited, notify, enqueueEmail, appUrl })
  const documents = {
    db,
    scope,
    publish,
    audited,
    notify,
    enqueueEmail,
    enqueueSlack,
    slack,
    appUrl,
    liveDocument,
  }
  registerDocumentRoutes(router, documents)
  registerMeetingRoutes(router, documents)
  if (storages) {
    registerExportRoutes(router, { db, storages, scope, audited, liveDocument })
  }
  if (storages && scanner) {
    registerFileRoutes(router, {
      db,
      storages,
      scanner,
      audit,
      fileMaxBytes,
      scope,
      audited,
      notify,
    })
  }

  return router
}
