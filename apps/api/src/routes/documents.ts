import {
  canEditDocuments,
  canReadDocuments,
  DOCUMENT_TITLE_MAX,
  documentBytes,
  isBlocks,
  isReadOnly,
  MAX_DOCUMENT_BYTES,
  SPEC_TITLE,
  specTemplate,
} from '@repo/core'
import { schema, type Database } from '@repo/db'
import { and, eq, sql } from 'drizzle-orm'
import type { Response, Router } from 'express'
import { z } from 'zod'
import { HttpError, parseBody } from '../http/errors'
import { loadProject, type Scope } from '../http/projects'

/** What the document routes share with the projects router. */
export interface DocumentContext {
  db: Database
  scope: (res: Response) => Promise<Scope>
  /** Tells the organization's open tabs that a document changed. */
  publish: (organizationId: string, message: Record<string, unknown>) => void
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A document as the page gets it. */
function view(row: {
  id: string
  kind: string
  title: string
  content: unknown
  revision: number
  updatedAt: Date
  updatedByName: string | null
}) {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    content: row.content,
    revision: row.revision,
    updatedAt: row.updatedAt,
    updatedByName: row.updatedByName,
  }
}

const documentColumns = {
  id: schema.document.id,
  kind: schema.document.kind,
  title: schema.document.title,
  content: schema.document.content,
  revision: schema.document.revision,
  updatedAt: schema.document.updatedAt,
  updatedByName: schema.user.name,
}

const saveBody = z.object({
  revision: z.number().int().min(1),
  title: z.string().trim().min(1).max(DOCUMENT_TITLE_MAX).optional(),
  content: z.unknown().optional(),
})

/**
 * Project documents (docs/adr/0008-documents.md): today the cahier des charges, written
 * with a block editor. The team writes, the direction reads, guests do not see it.
 * Two people saving over each other is refused (`revision`) until the editor is live.
 */
export function registerDocumentRoutes(router: Router, { db, scope, publish }: DocumentContext) {
  /** The project, if the caller may read its documents (404 else: no hint that it exists). */
  async function projectFor(res: Response, projectId: string) {
    const s = await scope(res)
    const { project, access } = await loadProject(db, s, projectId)
    if (!canReadDocuments(access)) throw new HttpError(404, 'not_found')
    return { s, project, access, canEdit: canEditDocuments(access) && !isReadOnly(project.status) }
  }

  async function specOf(projectId: string) {
    const [row] = await db
      .select(documentColumns)
      .from(schema.document)
      .leftJoin(schema.user, eq(schema.user.id, schema.document.updatedBy))
      .where(and(eq(schema.document.projectId, projectId), eq(schema.document.kind, 'spec')))
    return row ? view(row) : null
  }

  router.get('/:projectId/spec', async (req, res) => {
    const { project, canEdit } = await projectFor(res, req.params.projectId)
    res.json({ document: await specOf(project.id), template: specTemplate(), canEdit })
  })

  /** Starts the cahier des charges from its sections. Asking twice returns the same one. */
  router.post('/:projectId/spec', async (req, res) => {
    const { s, project, access } = await projectFor(res, req.params.projectId)
    if (!canEditDocuments(access)) throw new HttpError(403, 'forbidden')
    if (isReadOnly(project.status)) throw new HttpError(409, 'project_closed')
    const [created] = await db
      .insert(schema.document)
      .values({
        organizationId: s.organizationId,
        projectId: project.id,
        kind: 'spec',
        title: SPEC_TITLE,
        content: specTemplate(),
        createdBy: s.userId,
        updatedBy: s.userId,
      })
      // Someone else started it first: theirs stands.
      .onConflictDoNothing()
      .returning({ id: schema.document.id })
    const document = await specOf(project.id)
    if (created) publish(s.organizationId, { type: 'document.changed', projectId: project.id })
    res.status(created ? 201 : 200).json({ document })
  })

  router.patch('/:projectId/documents/:documentId', async (req, res) => {
    const body = parseBody(saveBody, req.body)
    const { s, project, access } = await projectFor(res, req.params.projectId)
    if (!canEditDocuments(access)) throw new HttpError(403, 'forbidden')
    if (isReadOnly(project.status)) throw new HttpError(409, 'project_closed')
    if (!UUID.test(req.params.documentId)) throw new HttpError(404, 'not_found')
    if (body.content !== undefined) {
      if (!isBlocks(body.content)) throw new HttpError(400, 'invalid_body')
      if (documentBytes(body.content) > MAX_DOCUMENT_BYTES) {
        throw new HttpError(413, 'document_too_large')
      }
    }

    // Compare and swap: the save only lands on the revision the person was looking at.
    const [saved] = await db
      .update(schema.document)
      .set({
        ...(body.content !== undefined && { content: body.content }),
        ...(body.title !== undefined && { title: body.title }),
        revision: sql`${schema.document.revision} + 1`,
        updatedBy: s.userId,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.document.id, req.params.documentId),
          eq(schema.document.projectId, project.id),
          eq(schema.document.revision, body.revision),
        ),
      )
      .returning({ id: schema.document.id })

    const [row] = await db
      .select(documentColumns)
      .from(schema.document)
      .leftJoin(schema.user, eq(schema.user.id, schema.document.updatedBy))
      .where(
        and(
          eq(schema.document.id, req.params.documentId),
          eq(schema.document.projectId, project.id),
        ),
      )
    if (!row) throw new HttpError(404, 'not_found')
    if (!saved) {
      // Someone saved in between: they get what is there now, to decide what to do.
      res.status(409).json({ error: 'document_changed', document: view(row) })
      return
    }
    publish(s.organizationId, {
      type: 'document.changed',
      projectId: project.id,
      documentId: row.id,
    })
    res.json({ document: view(row) })
  })
}
