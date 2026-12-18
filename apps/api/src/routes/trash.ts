import {
  canEditDocuments,
  canEditFiles,
  canEditMeeting,
  canEditProject,
  canEditTasks,
  isReadOnly,
  subtreeIds,
  taskKey,
  trashPurgeDate,
  type FolderNode,
  type ProjectIcon,
} from '@repo/core'
import {
  deleteFilesNow,
  deleteMeetingsNow,
  deleteProjectsNow,
  deleteTasksNow,
  schema,
  type Database,
  type Deleter,
  type StorageResolver,
  heldInTrash,
} from '@repo/db'
import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import { Router, type Request, type Response } from 'express'
import { z } from 'zod'
import { HttpError, parseBody } from '../http/errors'
import { scopeOf, type Scope } from '../http/projects'
import { sessionOf } from '../http/session'
import type { Publish } from './projects'

export const TRASH_TYPES = ['project', 'task', 'file', 'folder', 'meeting'] as const
export type TrashType = (typeof TRASH_TYPES)[number]

export interface TrashItem {
  type: TrashType
  id: string
  projectId: string
  name: string
  /** "RSW-12", "4,2 Mo", "3 éléments": what tells it apart, by type. */
  key?: string
  size?: number
  /** A meeting: when it was held. */
  heldAt?: Date
  /** A folder: what it holds. A project: its tasks and files. */
  holds?: { tasks?: number; files?: number; items?: number }
  deletedAt: Date
  deletedById: string | null
  deletedByName: string | null
  deletedByImage: string | null
  purgeAt: Date
}

/**
 * One trash for the user (mockup "Corbeille"): the projects, tasks, files and
 * folders they may restore, across the organization. Behind requireSession.
 */
export function trashRouter({
  db,
  storages,
  publish = () => {},
}: {
  db: Database
  storages?: StorageResolver
  publish?: Publish
}) {
  const router = Router()

  /**
   * What the caller may restore and delete for good: trashed projects they
   * manage (or all, as admin); in the open projects they work on, the trashed
   * tasks and meetings, and the files and folders put in the trash themselves (what
   * a trashed folder holds comes back with it). A meeting that is over only returns
   * for those who could delete it.
   */
  async function itemsOf(s: Scope) {
    const projects = await db
      .select({
        id: schema.project.id,
        name: schema.project.name,
        code: schema.project.code,
        icon: schema.project.icon,
        status: schema.project.status,
        deletedAt: schema.project.deletedAt,
        deletedBy: schema.project.deletedBy,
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
      .where(eq(schema.project.organizationId, s.organizationId))
    const access = (project: (typeof projects)[number]) => ({
      orgRole: s.orgRole,
      projectRole: project.myRole ?? null,
    })
    const trashedProjects = projects.filter((p) => p.deletedAt && canEditProject(access(p)))
    const open = projects.filter((p) => !p.deletedAt && !isReadOnly(p.status))
    const forFiles = open.filter((p) => canEditFiles(access(p))).map((p) => p.id)
    const forTasks = open.filter((p) => canEditTasks(access(p))).map((p) => p.id)
    const forMeetings = open.filter((p) => canEditDocuments(access(p))).map((p) => p.id)
    const meetings = forMeetings.length
      ? await db
          .select()
          .from(schema.meeting)
          .where(
            and(
              inArray(schema.meeting.projectId, forMeetings),
              isNotNull(schema.meeting.deletedAt),
            ),
          )
      : []

    const [folders, files, tasks, people, projectTasks, projectFiles] = await Promise.all([
      forFiles.length
        ? db
            .select()
            .from(schema.projectFolder)
            .where(inArray(schema.projectFolder.projectId, forFiles))
        : [],
      forFiles.length
        ? db
            .select()
            .from(schema.projectFile)
            .where(inArray(schema.projectFile.projectId, forFiles))
        : [],
      forTasks.length
        ? db
            .select()
            .from(schema.task)
            .where(and(inArray(schema.task.projectId, forTasks), isNotNull(schema.task.deletedAt)))
        : [],
      db
        .select({ id: schema.user.id, name: schema.user.name, image: schema.user.image })
        .from(schema.member)
        .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
        .where(eq(schema.member.organizationId, s.organizationId)),
      trashedProjects.length
        ? db
            .select({ projectId: schema.task.projectId })
            .from(schema.task)
            .where(
              inArray(
                schema.task.projectId,
                trashedProjects.map((p) => p.id),
              ),
            )
        : [],
      trashedProjects.length
        ? db
            .select({ projectId: schema.projectFile.projectId })
            .from(schema.projectFile)
            .where(
              inArray(
                schema.projectFile.projectId,
                trashedProjects.map((p) => p.id),
              ),
            )
        : [],
    ])
    const byId = new Map(people.map((p) => [p.id, p]))
    const tree = new Map<string, FolderNode>(folders.map((f) => [f.id, f]))
    const isLive = (folderId: string | null) => {
      for (let current = folderId; current; current = tree.get(current)?.parentId ?? null) {
        const folder = tree.get(current)
        if (!folder || folder.deletedAt) return false
      }
      return true
    }
    const count = (list: { projectId: string }[], projectId: string) =>
      list.filter((row) => row.projectId === projectId).length
    const projectById = new Map(projects.map((p) => [p.id, p]))
    const who = (id: string | null) => ({
      deletedById: id,
      deletedByName: id ? (byId.get(id)?.name ?? null) : null,
      deletedByImage: id ? (byId.get(id)?.image ?? null) : null,
    })

    const items: TrashItem[] = [
      ...trashedProjects.map((p) => ({
        type: 'project' as const,
        id: p.id,
        projectId: p.id,
        name: p.name,
        key: p.code,
        holds: { tasks: count(projectTasks, p.id), files: count(projectFiles, p.id) },
        deletedAt: p.deletedAt!,
        ...who(p.deletedBy),
        purgeAt: trashPurgeDate(p.deletedAt!),
      })),
      ...tasks.map((t) => ({
        type: 'task' as const,
        id: t.id,
        projectId: t.projectId,
        name: t.title,
        key: taskKey(projectById.get(t.projectId)!.code, t.number),
        deletedAt: t.deletedAt!,
        ...who(t.deletedBy),
        purgeAt: trashPurgeDate(t.deletedAt!),
      })),
      ...meetings
        .filter((m) => canEditMeeting(access(projectById.get(m.projectId)!), m, s.userId))
        .map((m) => ({
          type: 'meeting' as const,
          id: m.id,
          projectId: m.projectId,
          name: m.title,
          heldAt: m.startsAt,
          deletedAt: m.deletedAt!,
          ...who(m.deletedBy),
          purgeAt: trashPurgeDate(m.deletedAt!),
        })),
      ...files
        .filter((f) => f.deletedAt && isLive(f.folderId))
        .map((f) => ({
          type: 'file' as const,
          id: f.id,
          projectId: f.projectId,
          name: f.name,
          size: f.size,
          deletedAt: f.deletedAt!,
          ...who(f.deletedBy),
          purgeAt: trashPurgeDate(f.deletedAt!),
        })),
      ...folders
        .filter((f) => f.deletedAt && isLive(f.parentId))
        .map((f) => {
          const inside = subtreeIds(tree.values(), f.id)
          const held =
            [...inside].length -
            1 +
            files.filter((file) => file.folderId && inside.has(file.folderId)).length
          return {
            type: 'folder' as const,
            id: f.id,
            projectId: f.projectId,
            name: f.name,
            holds: { items: held },
            deletedAt: f.deletedAt!,
            ...who(f.deletedBy),
            purgeAt: trashPurgeDate(f.deletedAt!),
          }
        }),
    ].sort((a, b) => b.deletedAt.getTime() - a.deletedAt.getTime())

    const used = new Set(items.map((item) => item.projectId))
    return {
      items,
      projects: projects
        .filter((p) => used.has(p.id))
        .map((p) => ({ id: p.id, name: p.name, code: p.code, icon: p.icon as ProjectIcon }))
        .sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    }
  }

  router.get('/', async (_req, res) => {
    const s = await scopeOf(db, sessionOf(res))
    res.json(await itemsOf(s))
  })

  const ref = z.object({ type: z.enum(TRASH_TYPES), id: z.uuid() })
  const deleteBody = z.union([
    // "all" first: it narrows to the filters given, if any.
    z.object({
      all: z.literal(true),
      type: z.enum(TRASH_TYPES).optional(),
      projectId: z.uuid().optional(),
    }),
    z.object({ items: z.array(ref).min(1).max(500) }),
  ])

  /**
   * Deletes for good, now: the items picked, or the whole trash (within a type
   * or a project when given). An item the caller may not delete, or that is not
   * in the trash, refuses the whole request (404): nothing is deleted. Each item
   * is logged as `*.erased` with who did it.
   */
  router.post('/delete', async (req: Request, res: Response) => {
    const body = parseBody(deleteBody, req.body)
    const s = await scopeOf(db, sessionOf(res))
    const { items } = await itemsOf(s)
    let chosen: TrashItem[]
    if ('all' in body) {
      chosen = items.filter(
        (item) =>
          (!body.type ||
            item.type === body.type ||
            (body.type === 'file' && item.type === 'folder')) &&
          (!body.projectId || item.projectId === body.projectId),
      )
    } else {
      const allowed = new Map(items.map((item) => [`${item.type}:${item.id}`, item]))
      chosen = body.items.map((pick) => {
        const item = allowed.get(`${pick.type}:${pick.id}`)
        if (!item) throw new HttpError(404, 'not_found')
        return item
      })
    }

    // A file the cahier des charges was validated on stays: picked by hand it is refused,
    // emptying the trash passes over it. A project erased takes everything.
    const erased = new Set(
      chosen.filter((item) => item.type === 'project').map((item) => item.projectId),
    )
    const idsOf = (type: TrashType) =>
      chosen.filter((item) => item.type === type && !erased.has(item.projectId)).map((i) => i.id)
    const held = await heldInTrash(db, { fileIds: idsOf('file'), folderIds: idsOf('folder') })
    const isHeld = (item: TrashItem) => held.files.has(item.id) || held.folders.has(item.id)
    const kept = chosen.filter(isHeld).length
    if (kept > 0 && !('all' in body)) throw new HttpError(409, 'file_held')
    chosen = chosen.filter((item) => !isHeld(item))

    const session = sessionOf(res)
    const deleter: Deleter = {
      organizationId: s.organizationId,
      userId: s.userId,
      email: session.user.email,
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
    }
    const of = (type: TrashType) => chosen.filter((item) => item.type === type)
    let deleted = await deleteTasksNow(db, { ids: of('task').map((item) => item.id), deleter })
    deleted += await deleteMeetingsNow(db, { ids: of('meeting').map((item) => item.id), deleter })
    // Files and folders by project; a project that goes too takes the rest with it.
    const byProject = new Map<string, { fileIds: string[]; folderIds: string[] }>()
    for (const item of [...of('file'), ...of('folder')]) {
      const entry = byProject.get(item.projectId) ?? { fileIds: [], folderIds: [] }
      if (item.type === 'file') entry.fileIds.push(item.id)
      else entry.folderIds.push(item.id)
      byProject.set(item.projectId, entry)
    }
    for (const [projectId, ids] of byProject) {
      deleted += await deleteFilesNow(db, { storages, projectId, ...ids, deleter })
    }
    deleted += await deleteProjectsNow(db, {
      storages,
      ids: of('project').map((item) => item.id),
      deleter,
    })

    for (const projectId of new Set(chosen.map((item) => item.projectId))) {
      publish(s.organizationId, { type: 'project.changed', projectId })
    }
    res.json({ deleted, kept })
  })

  return router
}
