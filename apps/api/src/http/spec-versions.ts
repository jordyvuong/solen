import {
  canDecide,
  canViewProject,
  isBlankPhotograph,
  isProjectRole,
  samePhotograph,
  type DocumentBlock,
} from '@repo/core'
import { schema, type Database } from '@repo/db'
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { HttpError } from './errors'
import type { Tx } from './audited'
import type { Scope } from './projects'

/**
 * The text of a document open in the live editor, ahead of its last save: undefined when
 * no one has it open, null when it can no longer be read.
 */
export type LiveReader = (documentId: string) => DocumentBlock[] | null | undefined

export type VersionRow = typeof schema.documentVersion.$inferSelect

/** The cahier des charges as it is now: text and documents of reference. Null without one. */
export async function photographSpec(db: Database, projectId: string, live?: LiveReader) {
  const [spec] = await db
    .select({ id: schema.document.id, content: schema.document.content })
    .from(schema.document)
    .where(and(eq(schema.document.projectId, projectId), eq(schema.document.kind, 'spec')))
  if (!spec) return null
  const open = live?.(spec.id)
  if (open === null) throw new HttpError(409, 'document_unreadable')
  const files = await db
    .select({
      fileId: schema.projectFile.id,
      name: schema.projectFile.name,
      version: schema.projectFile.version,
      size: schema.projectFile.size,
      contentType: schema.projectFile.contentType,
    })
    .from(schema.documentFile)
    .innerJoin(schema.projectFile, eq(schema.projectFile.id, schema.documentFile.fileId))
    .where(and(eq(schema.documentFile.documentId, spec.id), isNull(schema.projectFile.deletedAt)))
    .orderBy(asc(schema.documentFile.addedAt))
  return { documentId: spec.id, content: open ?? spec.content, files }
}

export type SpecPhotograph = NonNullable<Awaited<ReturnType<typeof photographSpec>>>

/** The files a set of versions photographed, by version. */
export async function versionFiles(db: Database | Tx, versionIds: string[]) {
  if (versionIds.length === 0) return []
  return db
    .select({
      versionId: schema.documentVersionFile.versionId,
      fileId: schema.documentVersionFile.fileId,
      name: schema.documentVersionFile.name,
      version: schema.documentVersionFile.fileVersion,
      size: schema.documentVersionFile.size,
      contentType: schema.documentVersionFile.contentType,
    })
    .from(schema.documentVersionFile)
    .where(inArray(schema.documentVersionFile.versionId, versionIds))
}

/** The approved version in force, with its files. */
export async function latestApproved(db: Database | Tx, documentId: string) {
  const [version] = await db
    .select()
    .from(schema.documentVersion)
    .where(
      and(
        eq(schema.documentVersion.documentId, documentId),
        eq(schema.documentVersion.status, 'approved'),
      ),
    )
    .orderBy(desc(schema.documentVersion.number))
    .limit(1)
  if (!version) return null
  const files = await versionFiles(db, [version.id])
  return {
    ...version,
    files: files.map((file) => ({ ...file, fileId: file.fileId ?? '' })),
  }
}

/** Why the photograph cannot be put to validation, if it cannot. */
export async function photographError(db: Database | Tx, photograph: SpecPhotograph) {
  if (isBlankPhotograph(photograph)) return 'nothing_to_validate'
  const latest = await latestApproved(db, photograph.documentId)
  return latest && samePhotograph(latest, photograph) ? 'unchanged' : null
}

/** Writes the photograph as a pending request. */
export async function insertVersion(
  tx: Tx,
  s: Scope,
  projectId: string,
  photograph: SpecPhotograph,
  {
    message,
    requestedBy,
    fromLaunch = false,
  }: { message: string | null; requestedBy: string | null; fromLaunch?: boolean },
) {
  const owners = { organizationId: s.organizationId, projectId }
  const [version] = await tx
    .insert(schema.documentVersion)
    .values({
      ...owners,
      documentId: photograph.documentId,
      content: photograph.content,
      message,
      requestedBy,
      fromLaunch,
    })
    .returning()
  if (!version) throw new Error('version insert returned nothing')
  if (photograph.files.length > 0) {
    await tx.insert(schema.documentVersionFile).values(
      photograph.files.map((file) => ({
        ...owners,
        versionId: version.id,
        fileId: file.fileId,
        name: file.name,
        fileVersion: file.version,
        size: file.size,
        contentType: file.contentType,
      })),
    )
  }
  return version
}

/** The pending version becomes version n, the next of its document. */
export async function approveVersion(tx: Tx, version: VersionRow) {
  const [{ last } = { last: 0 }] = await tx
    .select({ last: sql<number>`coalesce(max(${schema.documentVersion.number}), 0)::int` })
    .from(schema.documentVersion)
    .where(eq(schema.documentVersion.documentId, version.documentId))
  await tx
    .update(schema.documentVersion)
    .set({ status: 'approved', number: last + 1, decidedAt: new Date() })
    .where(eq(schema.documentVersion.id, version.id))
  return last + 1
}

/**
 * The approval of the project's launch freezes the cahier des charges too: the direction
 * approved the project with it. A request still waiting is overtaken. Nothing to do when
 * it is blank or unchanged. Returns the new version, if there is one.
 */
export async function freezeAtLaunch(
  tx: Tx,
  s: Scope,
  projectId: string,
  photograph: SpecPhotograph,
  request: { message: string | null; requestedBy: string | null; comment: string | null },
) {
  if (await photographError(tx, photograph)) return null
  await tx
    .update(schema.documentVersion)
    .set({ status: 'cancelled', decidedAt: new Date() })
    .where(
      and(
        eq(schema.documentVersion.documentId, photograph.documentId),
        eq(schema.documentVersion.status, 'pending'),
      ),
    )
  const version = await insertVersion(tx, s, projectId, photograph, {
    message: request.message,
    requestedBy: request.requestedBy,
    fromLaunch: true,
  })
  await tx.insert(schema.validation).values({
    organizationId: s.organizationId,
    projectId,
    subjectType: 'document_version',
    subjectId: version.id,
    approverId: s.userId,
    decision: 'approve',
    comment: request.comment,
  })
  return { id: version.id, number: await approveVersion(tx, version) }
}

/** The requests on a cahier des charges this person must decide ("Ce qui m'attend"). */
export async function awaitingVersions(db: Database, s: Scope) {
  const pending = await db
    .select({
      id: schema.documentVersion.id,
      message: schema.documentVersion.message,
      createdAt: schema.documentVersion.createdAt,
      requestedBy: schema.documentVersion.requestedBy,
      requesterName: schema.user.name,
      projectId: schema.project.id,
      projectName: schema.project.name,
      projectIcon: schema.project.icon,
    })
    .from(schema.documentVersion)
    .innerJoin(schema.project, eq(schema.project.id, schema.documentVersion.projectId))
    .leftJoin(schema.user, eq(schema.user.id, schema.documentVersion.requestedBy))
    .where(
      and(
        eq(schema.documentVersion.organizationId, s.organizationId),
        eq(schema.documentVersion.status, 'pending'),
        isNull(schema.project.deletedAt),
      ),
    )
    .orderBy(asc(schema.documentVersion.createdAt))
  if (pending.length === 0) return []
  const [members, decided] = await Promise.all([
    db
      .select({
        projectId: schema.projectMember.projectId,
        userId: schema.projectMember.userId,
        role: schema.projectMember.role,
      })
      .from(schema.projectMember)
      .where(
        inArray(
          schema.projectMember.projectId,
          pending.map((version) => version.projectId),
        ),
      ),
    db
      .select({ versionId: schema.validation.subjectId })
      .from(schema.validation)
      .where(
        and(
          eq(schema.validation.subjectType, 'document_version'),
          eq(schema.validation.approverId, s.userId),
        ),
      ),
  ])
  return pending
    .filter((version) => {
      if (decided.some((d) => d.versionId === version.id)) return false
      const team = members.filter((m) => m.projectId === version.projectId)
      const role = team.find((m) => m.userId === s.userId)?.role
      const projectRole = isProjectRole(role) ? role : null
      if (!canViewProject({ orgRole: s.orgRole, projectRole })) return false
      return canDecide({
        kind: 'acceptance',
        orgRole: s.orgRole,
        projectRole,
        userId: s.userId,
        approverIds: team.filter((m) => m.role === 'approver').map((m) => m.userId),
        requestedBy: version.requestedBy,
      })
    })
    .map(({ requestedBy: _, ...version }) => ({
      ...version,
      kind: 'spec' as const,
      phaseId: null,
      phaseName: null,
      nextPhaseName: null,
      criteria: { total: 0, done: 0 },
    }))
}
