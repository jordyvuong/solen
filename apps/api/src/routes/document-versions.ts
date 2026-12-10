import {
  canDecide,
  canEditDocuments,
  canEditProject,
  canReadDocuments,
  canRequestGate,
  canValidateDirectly,
  COMMENT_MAX,
  decidingApprovers,
  decisionError,
  diffDocuments,
  gateOutcome,
  isBlankPhotograph,
  isProjectRole,
  isReadOnly,
  isSelfValidation,
  samePhotograph,
} from '@repo/core'
import { schema, type Database } from '@repo/db'
import type { EmailJob } from '@repo/queue'
import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import type { Response, Router } from 'express'
import { z } from 'zod'
import type { Audited, Entry } from '../http/audited'
import { HttpError, parseBody } from '../http/errors'
import { loadProject, type Scope } from '../http/projects'
import { sessionOf } from '../http/session'
import {
  approveVersion,
  insertVersion,
  latestApproved,
  photographError,
  photographSpec,
  versionFiles,
  type LiveReader,
  type VersionRow,
} from '../http/spec-versions'

export interface VersionContext {
  db: Database
  scope: (res: Response) => Promise<Scope>
  audited: Audited
  notify: (s: Scope, projectId: string) => void
  enqueueEmail: (job: EmailJob) => Promise<void>
  appUrl: string
  /** The open documents: a photograph takes what is on screen, not the last save. */
  liveDocument?: LiveReader
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const message = z
  .string()
  .trim()
  .max(COMMENT_MAX)
  .transform((value) => value || null)
  .nullable()
  .optional()
const SUBJECT = 'le cahier des charges'

/**
 * Versions of the cahier des charges (docs/adr/0008-documents.md, decision 12). Asking for
 * its validation photographs it; the rules of who asks and who decides are those of the
 * project's acceptance (ADR 0004): the project's approvers, never on their own request,
 * the manager directly when no one else would decide.
 */
export function registerVersionRoutes(
  router: Router,
  { db, scope, audited, notify, enqueueEmail, appUrl, liveDocument }: VersionContext,
) {
  async function projectFor(res: Response, projectId: string) {
    const s = await scope(res)
    const { project, access } = await loadProject(db, s, projectId)
    // Who may not read the documents does not learn that there is one.
    if (!canReadDocuments(access)) throw new HttpError(404, 'not_found')
    const projectRole = isProjectRole(access.projectRole) ? access.projectRole : null
    return { s, project, access, projectRole }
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

  const approversOf = (members: { userId: string; role: string }[]) =>
    members.filter((member) => member.role === 'approver').map((member) => member.userId)

  async function loadVersion(projectId: string, versionId: string) {
    if (!UUID.test(versionId)) throw new HttpError(404, 'not_found')
    const [version] = await db
      .select()
      .from(schema.documentVersion)
      .where(
        and(
          eq(schema.documentVersion.id, versionId),
          eq(schema.documentVersion.projectId, projectId),
        ),
      )
      .limit(1)
    if (!version) throw new HttpError(404, 'not_found')
    return version
  }

  /** Versions as the page gets them, with their files and decisions (without the text). */
  async function views(rows: VersionRow[]) {
    const ids = rows.map((row) => row.id)
    const [files, validations, people] = await Promise.all([
      versionFiles(db, ids),
      ids.length === 0
        ? []
        : db
            .select({
              versionId: schema.validation.subjectId,
              approverId: schema.validation.approverId,
              approverName: schema.user.name,
              decision: schema.validation.decision,
              comment: schema.validation.comment,
              createdAt: schema.validation.createdAt,
            })
            .from(schema.validation)
            .leftJoin(schema.user, eq(schema.user.id, schema.validation.approverId))
            .where(
              and(
                eq(schema.validation.subjectType, 'document_version'),
                inArray(schema.validation.subjectId, ids),
              ),
            )
            .orderBy(asc(schema.validation.createdAt)),
      db
        .select({ id: schema.user.id, name: schema.user.name })
        .from(schema.user)
        .where(inArray(schema.user.id, rows.flatMap((row) => row.requestedBy ?? []).concat(''))),
    ])
    return rows.map(({ content: _, organizationId: _o, projectId: _p, ...row }) => ({
      ...row,
      requesterName: people.find((person) => person.id === row.requestedBy)?.name ?? null,
      files: files.filter((f) => f.versionId === row.id).map(({ versionId: _v, ...f }) => f),
      validations: validations
        .filter((v) => v.versionId === row.id)
        .map(({ versionId: _v, ...v }) => v),
    }))
  }

  /** The versions, newest first, and what the caller may do now. */
  router.get('/:projectId/spec/versions', async (req, res) => {
    const { s, project, access, projectRole } = await projectFor(res, req.params.projectId)
    const photograph = await photographSpec(db, project.id)
    const rows = photograph
      ? await db
          .select()
          .from(schema.documentVersion)
          .where(eq(schema.documentVersion.documentId, photograph.documentId))
          .orderBy(desc(schema.documentVersion.createdAt))
      : []
    const members = await team(project.id)
    const approverIds = approversOf(members)
    const open = !isReadOnly(project.status)
    const who = { kind: 'acceptance' as const, orgRole: s.orgRole, projectRole, userId: s.userId }
    const latest = photograph ? await latestApproved(db, photograph.documentId) : null
    const versions = await views(rows)
    res.json({
      versions: versions.map((version) => {
        const waiting = open && version.status === 'pending'
        return {
          ...version,
          canDecide:
            waiting &&
            !version.validations.some((v) => v.approverId === s.userId) &&
            canDecide({ ...who, approverIds, requestedBy: version.requestedBy }),
          canCancel: waiting && (version.requestedBy === s.userId || canEditProject(access)),
        }
      }),
      /** Anything differs from the version in force (true without one). */
      changed: !latest || !photograph || !samePhotograph(latest, photograph),
      blank: !photograph || isBlankPhotograph(photograph),
      canRequest: open && canEditDocuments(access) && canRequestGate('acceptance', who),
      direct: canValidateDirectly({ ...who, approverIds }),
    })
  })

  /** One version with its text, to read it as it was. */
  router.get('/:projectId/spec/versions/:versionId', async (req, res) => {
    const { project } = await projectFor(res, req.params.projectId)
    const row = await loadVersion(project.id, req.params.versionId)
    const [view] = await views([row])
    res.json({ ...view, content: row.content })
  })

  /**
   * The text as it is now read against a version (`?base=<id>`, by default the version in
   * force): what was added, edited and removed, and which documents of reference changed
   * (docs/adr/0008-documents.md, decision 13). `?summary=true` leaves the text out, for the
   * count shown on the page.
   */
  router.get('/:projectId/spec/compare', async (req, res) => {
    const { project } = await projectFor(res, req.params.projectId)
    const photograph = await photographSpec(db, project.id, liveDocument)
    if (!photograph) throw new HttpError(404, 'not_found')
    const asked = typeof req.query.base === 'string' && req.query.base ? req.query.base : null
    const base = asked
      ? await loadVersion(project.id, asked).then(async (row) => ({
          id: row.id,
          number: row.number,
          status: row.status,
          content: row.content,
          files: await versionFiles(db, [row.id]),
        }))
      : await latestApproved(db, photograph.documentId)
    if (!base) throw new HttpError(404, 'not_found')
    const diff = diffDocuments(base.content, photograph.content, {
      before: base.files.map((file) => ({
        fileId: file.fileId || null,
        name: file.name,
        version: file.version,
      })),
      after: photograph.files,
    })
    res.json({
      base: { id: base.id, number: base.number, status: base.status },
      summary: diff.summary,
      files: diff.files,
      ...(req.query.summary === 'true' ? {} : { blocks: diff.blocks }),
    })
  })

  /**
   * Asks for the validation of the cahier des charges as it is now. When no one else would
   * decide, the manager validates directly (`decision`), request and decision together.
   */
  router.post('/:projectId/spec/versions', async (req, res) => {
    const body = parseBody(
      z.object({ message, decision: z.literal('approve').optional() }),
      req.body ?? {},
    )
    const { s, project, access, projectRole } = await projectFor(res, req.params.projectId)
    if (isReadOnly(project.status)) throw new HttpError(409, 'project_closed')
    const who = { kind: 'acceptance' as const, orgRole: s.orgRole, projectRole, userId: s.userId }
    if (!canEditDocuments(access) || !canRequestGate('acceptance', who)) {
      throw new HttpError(403, 'forbidden')
    }
    const photograph = await photographSpec(db, project.id, liveDocument)
    if (!photograph) throw new HttpError(404, 'not_found')
    const invalid = await photographError(db, photograph)
    if (invalid) throw new HttpError(409, invalid)
    const members = await team(project.id)
    const approverIds = approversOf(members)
    const direct = canValidateDirectly({ ...who, approverIds })
    if (body.decision && !direct) throw new HttpError(403, 'forbidden')
    if (!body.decision && direct) throw new HttpError(409, 'validate_directly')

    const created = await audited(req, res, s, async (tx) => {
      const version = await insertVersion(tx, s, project.id, photograph, {
        message: body.message ?? null,
        requestedBy: s.userId,
      })
      const requested: Entry = {
        action: 'document.validation_requested',
        targetType: 'project',
        targetId: project.id,
        metadata: { versionId: version.id, direct: Boolean(body.decision) },
      }
      if (!body.decision) return { result: version, entry: requested }
      await tx.insert(schema.validation).values({
        organizationId: s.organizationId,
        projectId: project.id,
        subjectType: 'document_version',
        subjectId: version.id,
        approverId: s.userId,
        decision: 'approve',
        comment: body.message ?? null,
      })
      const number = await approveVersion(tx, version)
      return {
        result: { ...version, status: 'approved' as const, number },
        entry: [
          requested,
          {
            action: 'document.version_approved',
            targetType: 'project',
            targetId: project.id,
            metadata: { versionId: version.id, number, selfValidation: true },
          },
        ],
      }
    }).catch((error: unknown) => {
      // Two requests at once: the unique index keeps a single pending one.
      const cause = (error as { cause?: { code?: string } }).cause ?? error
      if ((cause as { code?: string }).code === '23505') {
        throw new HttpError(409, 'version_pending')
      }
      throw error
    })
    notify(s, project.id)
    if (!body.decision) {
      const ids = decidingApprovers({ approverIds, requestedBy: s.userId })
      const told = members.filter((member) =>
        ids.length > 0 ? ids.includes(member.userId) : member.role === 'project_manager',
      )
      await send(
        told
          .filter((person) => person.userId !== s.userId)
          .map((person) => ({
            template: 'gate-requested' as const,
            to: person.email,
            data: {
              name: person.name,
              requesterName: sessionOf(res).user.name,
              projectName: project.name,
              subject: SUBJECT,
              message: created.message,
              url: versionUrl(project.id, created.id),
            },
          })),
      )
    }
    res.status(201).json({ id: created.id, status: created.status, number: created.number })
  })

  /** The requester, or the manager, withdraws a request still waiting. */
  router.post('/:projectId/spec/versions/:versionId/cancel', async (req, res) => {
    const { s, project, access } = await projectFor(res, req.params.projectId)
    if (isReadOnly(project.status)) throw new HttpError(409, 'project_closed')
    const version = await loadVersion(project.id, req.params.versionId)
    if (version.requestedBy !== s.userId && !canEditProject(access)) {
      throw new HttpError(403, 'forbidden')
    }
    await audited(req, res, s, async (tx) => {
      const [cancelled] = await tx
        .update(schema.documentVersion)
        .set({ status: 'cancelled', decidedAt: new Date() })
        .where(
          and(
            eq(schema.documentVersion.id, version.id),
            eq(schema.documentVersion.status, 'pending'),
          ),
        )
        .returning({ id: schema.documentVersion.id })
      if (!cancelled) throw new HttpError(409, 'version_not_pending')
      return {
        result: undefined,
        entry: {
          action: 'document.validation_cancelled',
          targetType: 'project',
          targetId: project.id,
          metadata: { versionId: version.id },
        },
      }
    })
    notify(s, project.id)
    res.status(204).end()
  })

  /** Approve or refuse (with a comment). Every deciding approver must approve; one refusal ends it. */
  router.post('/:projectId/spec/versions/:versionId/decisions', async (req, res) => {
    const body = parseBody(
      z.object({ decision: z.enum(['approve', 'reject']), comment: message }),
      req.body,
    )
    const { s, project, projectRole } = await projectFor(res, req.params.projectId)
    if (isReadOnly(project.status)) throw new HttpError(409, 'project_closed')
    const version = await loadVersion(project.id, req.params.versionId)
    const approverIds = approversOf(await team(project.id))
    const context = {
      kind: 'acceptance' as const,
      orgRole: s.orgRole,
      projectRole,
      userId: s.userId,
      approverIds,
      requestedBy: version.requestedBy,
    }
    if (!canDecide(context)) throw new HttpError(403, 'forbidden')
    const invalid = decisionError(body.decision, body.comment, [])
    if (invalid) throw new HttpError(400, invalid)

    const outcome = await audited(req, res, s, async (tx) => {
      // Decisions of one request queue up: the last approver sees the others.
      const [fresh] = await tx
        .select()
        .from(schema.documentVersion)
        .where(eq(schema.documentVersion.id, version.id))
        .for('update')
      if (fresh?.status !== 'pending') throw new HttpError(409, 'version_not_pending')
      const [inserted] = await tx
        .insert(schema.validation)
        .values({
          organizationId: s.organizationId,
          projectId: project.id,
          subjectType: 'document_version',
          subjectId: version.id,
          approverId: s.userId,
          decision: body.decision,
          comment: body.comment ?? null,
        })
        .onConflictDoNothing()
        .returning()
      if (!inserted) throw new HttpError(409, 'already_decided')
      const decisions = await tx
        .select({
          approverId: schema.validation.approverId,
          decision: schema.validation.decision,
        })
        .from(schema.validation)
        .where(
          and(
            eq(schema.validation.subjectType, 'document_version'),
            eq(schema.validation.subjectId, version.id),
          ),
        )
      const deciders = decidingApprovers(context)
      const status = gateOutcome(
        deciders,
        decisions.map((d) => ({ approverId: d.approverId ?? '', decision: d.decision })),
        { anyOne: deciders.length === 0 },
      )
      const entries: Entry[] = [
        {
          action: body.decision === 'reject' ? 'validation.rejected' : 'validation.approved',
          targetType: 'project',
          targetId: project.id,
          metadata: {
            versionId: version.id,
            comment: body.comment ?? null,
            selfValidation: isSelfValidation(context),
          },
        },
      ]
      if (status === 'rejected') {
        await tx
          .update(schema.documentVersion)
          .set({ status: 'rejected', decidedAt: new Date() })
          .where(eq(schema.documentVersion.id, version.id))
        entries.push({
          action: 'document.version_rejected',
          targetType: 'project',
          targetId: project.id,
          metadata: { versionId: version.id },
        })
      } else if (status !== 'pending') {
        const number = await approveVersion(tx, fresh)
        entries.push({
          action: 'document.version_approved',
          targetType: 'project',
          targetId: project.id,
          metadata: { versionId: version.id, number },
        })
      }
      return {
        result: status === 'approved_with_reservations' ? 'approved' : status,
        entry: entries,
      }
    })
    notify(s, project.id)

    if (outcome !== 'pending' && version.requestedBy && version.requestedBy !== s.userId) {
      const [requester] = await db
        .select({ name: schema.user.name, email: schema.user.email })
        .from(schema.user)
        .where(eq(schema.user.id, version.requestedBy))
        .limit(1)
      if (requester) {
        await send([
          {
            template: 'gate-decided',
            to: requester.email,
            data: {
              name: requester.name,
              projectName: project.name,
              subject: SUBJECT,
              outcome: outcome === 'rejected' ? 'rejected' : 'approved',
              deciderName: sessionOf(res).user.name,
              comment: body.comment ?? null,
              url: versionUrl(project.id, version.id),
            },
          },
        ])
      }
    }
    res.json({ status: outcome })
  })

  const versionUrl = (projectId: string, versionId: string) =>
    `${appUrl}/projets/${projectId}/cahier-des-charges?version=${versionId}`

  /** Emails are a courtesy: a queue outage never undoes a decision already written. */
  async function send(jobs: EmailJob[]) {
    for (const job of jobs) {
      try {
        await enqueueEmail(job)
      } catch (error) {
        console.error('version email not queued', job.template, error)
      }
    }
  }
}
