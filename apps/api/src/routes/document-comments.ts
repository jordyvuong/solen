import {
  canBeMentioned,
  canCommentDocuments,
  canDeleteComment,
  canEditComment,
  canReadDocuments,
  DOCUMENT_COMMENT_MAX,
  isReadOnly,
  parseAnchor,
  quoteOf,
} from '@repo/core'
import { schema } from '@repo/db'
import { and, asc, eq } from 'drizzle-orm'
import type { Response, Router } from 'express'
import { z } from 'zod'
import { HttpError, parseBody } from '../http/errors'
import { loadProject } from '../http/projects'
import { namedIn, tellMentioned } from '../http/mentions'
import { sessionOf } from '../http/session'
import type { DocumentContext } from './documents'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const body = z.string().trim().min(1).max(DOCUMENT_COMMENT_MAX)
const newThread = z.object({
  body,
  /** Where the passage is, as Yjs relative positions; absent for the whole document. */
  anchor: z.unknown().optional(),
  quote: z.string().max(5000).optional(),
})

/**
 * Comments on the cahier des charges (docs/adr/0008-documents.md, decision 14): threads on
 * a passage or on the whole document, replies, resolution. The team comments, the direction
 * reads, guests do not see them. Unlike the text, they are written through these routes:
 * who wrote what, and who may delete it, is for the server to say.
 */
export function registerCommentRoutes(router: Router, context: DocumentContext) {
  const { db, scope, audited, publish, enqueueEmail, appUrl } = context

  async function projectFor(res: Response, projectId: string) {
    const s = await scope(res)
    const { project, access } = await loadProject(db, s, projectId)
    if (!canReadDocuments(access)) throw new HttpError(404, 'not_found')
    return { s, project, access }
  }

  /** The same, for a change: the team only, and not once the project is closed. */
  async function writableFor(res: Response, projectId: string) {
    const found = await projectFor(res, projectId)
    if (!canCommentDocuments(found.access)) throw new HttpError(403, 'forbidden')
    if (isReadOnly(found.project.status)) throw new HttpError(409, 'project_closed')
    return found
  }

  async function specId(projectId: string) {
    const [row] = await db
      .select({ id: schema.document.id })
      .from(schema.document)
      .where(and(eq(schema.document.projectId, projectId), eq(schema.document.kind, 'spec')))
    if (!row) throw new HttpError(404, 'not_found')
    return row.id
  }

  async function loadThread(projectId: string, threadId: string) {
    if (!UUID.test(threadId)) throw new HttpError(404, 'not_found')
    const [thread] = await db
      .select()
      .from(schema.documentThread)
      .where(
        and(eq(schema.documentThread.id, threadId), eq(schema.documentThread.projectId, projectId)),
      )
    if (!thread) throw new HttpError(404, 'not_found')
    return thread
  }

  async function loadComment(threadId: string, commentId: string) {
    if (!UUID.test(commentId)) throw new HttpError(404, 'not_found')
    const [comment] = await db
      .select()
      .from(schema.documentComment)
      .where(
        and(
          eq(schema.documentComment.id, commentId),
          eq(schema.documentComment.threadId, threadId),
        ),
      )
    if (!comment) throw new HttpError(404, 'not_found')
    return comment
  }

  /** Who a comment may name: the team of the project, guests excepted. */
  async function mentionable(projectId: string) {
    const members = await db
      .select({
        id: schema.user.id,
        name: schema.user.name,
        email: schema.user.email,
        image: schema.user.image,
        role: schema.projectMember.role,
      })
      .from(schema.projectMember)
      .innerJoin(schema.user, eq(schema.user.id, schema.projectMember.userId))
      .where(eq(schema.projectMember.projectId, projectId))
    return members.filter((member) => canBeMentioned(member.role, 'document'))
  }

  const changed = (organizationId: string, projectId: string) =>
    publish(organizationId, { type: 'document.comments', projectId })

  /** Writes to the people a comment names (`named`, found by `namedIn`). */
  function tell(params: {
    projectId: string
    projectName: string
    people: Awaited<ReturnType<typeof mentionable>>
    named: string[]
    authorName: string
    text: string
  }) {
    return tellMentioned({
      people: params.people,
      named: params.named,
      enqueueEmail,
      build: (person) => ({
        template: 'document-mention',
        to: person.email,
        data: {
          name: person.name,
          authorName: params.authorName,
          projectName: params.projectName,
          comment: params.text,
          url: `${appUrl}/projets/${params.projectId}/cahier-des-charges`,
        },
      }),
    })
  }

  router.get('/:projectId/spec/comments', async (req, res) => {
    const { s, project, access } = await projectFor(res, req.params.projectId)
    const documentId = await specId(project.id)
    const canWrite = canCommentDocuments(access)
    const [threads, comments, people, mentionablePeople] = await Promise.all([
      db
        .select({
          id: schema.documentThread.id,
          anchor: schema.documentThread.anchor,
          quote: schema.documentThread.quote,
          createdAt: schema.documentThread.createdAt,
          resolvedAt: schema.documentThread.resolvedAt,
          resolvedBy: schema.documentThread.resolvedBy,
        })
        .from(schema.documentThread)
        .where(eq(schema.documentThread.documentId, documentId))
        .orderBy(asc(schema.documentThread.createdAt)),
      db
        .select({
          id: schema.documentComment.id,
          threadId: schema.documentComment.threadId,
          authorId: schema.documentComment.authorId,
          body: schema.documentComment.body,
          mentions: schema.documentComment.mentions,
          createdAt: schema.documentComment.createdAt,
          editedAt: schema.documentComment.editedAt,
        })
        .from(schema.documentComment)
        .innerJoin(
          schema.documentThread,
          eq(schema.documentThread.id, schema.documentComment.threadId),
        )
        .where(eq(schema.documentThread.documentId, documentId))
        .orderBy(asc(schema.documentComment.createdAt)),
      db
        .select({ id: schema.user.id, name: schema.user.name, image: schema.user.image })
        .from(schema.user)
        .innerJoin(schema.member, eq(schema.member.userId, schema.user.id))
        .where(eq(schema.member.organizationId, s.organizationId)),
      canWrite ? mentionable(project.id) : [],
    ])
    const names = new Map(people.map((person) => [person.id, person.name]))
    const images = new Map(people.map((person) => [person.id, person.image]))
    const byThread = new Map<string, typeof comments>()
    for (const comment of comments) {
      byThread.set(comment.threadId, [...(byThread.get(comment.threadId) ?? []), comment])
    }
    res.json({
      canComment: canWrite && !isReadOnly(project.status),
      // Who a comment can name, for the `@` of the writing box.
      people: mentionablePeople.map(({ id, name, image }) => ({ id, name, image })),
      threads: threads.map((thread) => ({
        id: thread.id,
        anchor: thread.anchor,
        quote: thread.quote,
        createdAt: thread.createdAt,
        resolvedAt: thread.resolvedAt,
        resolvedByName: thread.resolvedBy ? (names.get(thread.resolvedBy) ?? null) : null,
        comments: (byThread.get(thread.id) ?? []).map((comment) => ({
          id: comment.id,
          authorId: comment.authorId,
          authorName: comment.authorId ? (names.get(comment.authorId) ?? null) : null,
          authorImage: comment.authorId ? (images.get(comment.authorId) ?? null) : null,
          body: comment.body,
          // Their names, to show the `@name` of the text as a name.
          mentions: comment.mentions.flatMap((id) => names.get(id) ?? []),
          createdAt: comment.createdAt,
          editedAt: comment.editedAt,
          canEdit: canEditComment(comment.authorId, s.userId),
          canDelete: canWrite && canDeleteComment(access, comment.authorId, s.userId),
        })),
      })),
    })
  })

  router.post('/:projectId/spec/comments', async (req, res) => {
    const input = parseBody(newThread, req.body)
    const { s, project } = await writableFor(res, req.params.projectId)
    const documentId = await specId(project.id)
    const anchor =
      input.anchor === undefined || input.anchor === null ? null : parseAnchor(input.anchor)
    if (input.anchor !== undefined && input.anchor !== null && !anchor) {
      throw new HttpError(400, 'invalid_anchor')
    }
    const author = sessionOf(res).user
    const people = await mentionable(project.id)
    const mentions = namedIn(input.body, people, s.userId)
    const created = await db.transaction(async (tx) => {
      const [thread] = await tx
        .insert(schema.documentThread)
        .values({
          organizationId: s.organizationId,
          projectId: project.id,
          documentId,
          anchor,
          quote: anchor && input.quote ? quoteOf(input.quote) || null : null,
          createdBy: s.userId,
        })
        .returning({ id: schema.documentThread.id })
      await tx.insert(schema.documentComment).values({
        organizationId: s.organizationId,
        projectId: project.id,
        threadId: thread!.id,
        authorId: s.userId,
        body: input.body,
        mentions,
      })
      return thread!
    })
    changed(s.organizationId, project.id)
    await tell({
      projectId: project.id,
      projectName: project.name,
      people,
      named: mentions,
      authorName: author.name,
      text: input.body,
    })
    res.status(201).json({ id: created.id })
  })

  router.post('/:projectId/spec/comments/:threadId/replies', async (req, res) => {
    const input = parseBody(z.object({ body }), req.body)
    const { s, project } = await writableFor(res, req.params.projectId)
    const thread = await loadThread(project.id, req.params.threadId)
    const people = await mentionable(project.id)
    const mentions = namedIn(input.body, people, s.userId)
    const [reply] = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(schema.documentComment)
        .values({
          organizationId: s.organizationId,
          projectId: project.id,
          threadId: thread.id,
          authorId: s.userId,
          body: input.body,
          mentions,
        })
        .returning({ id: schema.documentComment.id })
      await tx
        .update(schema.documentThread)
        .set({ updatedAt: new Date() })
        .where(eq(schema.documentThread.id, thread.id))
      return inserted
    })
    changed(s.organizationId, project.id)
    await tell({
      projectId: project.id,
      projectName: project.name,
      people,
      named: mentions,
      authorName: sessionOf(res).user.name,
      text: input.body,
    })
    res.status(201).json({ id: reply!.id })
  })

  router.patch('/:projectId/spec/comments/:threadId/comments/:commentId', async (req, res) => {
    const input = parseBody(z.object({ body }), req.body)
    const { s, project } = await writableFor(res, req.params.projectId)
    const thread = await loadThread(project.id, req.params.threadId)
    const comment = await loadComment(thread.id, req.params.commentId)
    if (!canEditComment(comment.authorId, s.userId)) throw new HttpError(403, 'forbidden')
    const people = await mentionable(project.id)
    const before = new Set(comment.mentions)
    const mentions = namedIn(input.body, people, s.userId)
    await db
      .update(schema.documentComment)
      .set({ body: input.body, mentions, editedAt: new Date() })
      .where(eq(schema.documentComment.id, comment.id))
    changed(s.organizationId, project.id)
    // Only people added by the edit are written to: the others were, when it was first sent.
    const added = mentions.filter((id) => !before.has(id))
    if (added.length > 0) {
      await tell({
        projectId: project.id,
        projectName: project.name,
        people,
        named: added,
        authorName: sessionOf(res).user.name,
        text: input.body,
      })
    }
    res.status(204).end()
  })

  router.delete('/:projectId/spec/comments/:threadId/comments/:commentId', async (req, res) => {
    const { s, project, access } = await writableFor(res, req.params.projectId)
    const thread = await loadThread(project.id, req.params.threadId)
    const comment = await loadComment(thread.id, req.params.commentId)
    if (!canDeleteComment(access, comment.authorId, s.userId)) throw new HttpError(403, 'forbidden')
    await audited(req, res, s, async (tx) => {
      const messages = await tx
        .select({ id: schema.documentComment.id })
        .from(schema.documentComment)
        .where(eq(schema.documentComment.threadId, thread.id))
      // The last message of a thread takes the thread with it.
      const wholeThread = messages.length <= 1
      if (wholeThread) {
        await tx.delete(schema.documentThread).where(eq(schema.documentThread.id, thread.id))
      } else {
        await tx.delete(schema.documentComment).where(eq(schema.documentComment.id, comment.id))
      }
      return {
        result: undefined,
        entry: {
          action: 'document.comment_deleted' as const,
          targetType: 'project',
          targetId: project.id,
          metadata: {
            threadId: thread.id,
            commentId: comment.id,
            authorId: comment.authorId,
            wholeThread,
          },
        },
      }
    })
    changed(s.organizationId, project.id)
    res.status(204).end()
  })

  router.post('/:projectId/spec/comments/:threadId/resolution', async (req, res) => {
    const input = parseBody(z.object({ resolved: z.boolean() }), req.body)
    const { s, project } = await writableFor(res, req.params.projectId)
    const thread = await loadThread(project.id, req.params.threadId)
    await db
      .update(schema.documentThread)
      .set(
        input.resolved
          ? { resolvedAt: new Date(), resolvedBy: s.userId }
          : { resolvedAt: null, resolvedBy: null },
      )
      .where(eq(schema.documentThread.id, thread.id))
    changed(s.organizationId, project.id)
    res.status(204).end()
  })
}
