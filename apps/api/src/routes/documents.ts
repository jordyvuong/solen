import {
  blankSpec,
  canEditDocuments,
  canReadDocuments,
  isReadOnly,
  SPEC_TITLE,
  specTemplate,
} from '@repo/core'
import { schema } from '@repo/db'
import type { SlackJob } from '@repo/queue'
import { and, eq } from 'drizzle-orm'
import type { Response, Router } from 'express'
import { z } from 'zod'
import { HttpError, parseBody } from '../http/errors'
import { loadProject } from '../http/projects'
import type { SlackGateway } from '../slack/gateway'
import { registerCommentRoutes } from './document-comments'
import { registerVersionRoutes, type VersionContext } from './document-versions'

/** What the document routes share with the projects router. */
export interface DocumentContext extends VersionContext {
  /** Tells the organization's open tabs that a document changed. */
  publish: (organizationId: string, message: Record<string, unknown>) => void
  /** Slack, for the minutes (ADR 0010); absent when the connector is not mounted. */
  slack?: { gateway: SlackGateway; serverSecret: string }
  enqueueSlack: (job: SlackJob) => Promise<void>
}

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

/**
 * Project documents (docs/adr/0008-documents.md): today the cahier des charges, written
 * with a block editor. The team writes, the direction reads, guests do not see it.
 * The text is written through the live socket (document-sync.ts), not through these routes.
 */
export function registerDocumentRoutes(router: Router, context: DocumentContext) {
  const { db, scope, publish } = context
  registerVersionRoutes(router, context)
  registerCommentRoutes(router, context)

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

  /**
   * Starts the cahier des charges, from its sections or blank (`blank`, when a document
   * received stands for it). Asking twice returns the same one.
   */
  router.post('/:projectId/spec', async (req, res) => {
    const body = parseBody(z.object({ blank: z.boolean().optional() }), req.body ?? {})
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
        content: body.blank ? blankSpec() : specTemplate(),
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
}
