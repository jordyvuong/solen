import { projectKey, subtreeIds, TRASH_RETENTION_DAYS, trashItemKey, versionsKey } from '@repo/core'
import type { Storage } from '@repo/storage'
import { and, eq, inArray, isNotNull, lte } from 'drizzle-orm'
import type { Database } from './index'
import * as schema from './schema/index'

interface PurgeOptions {
  /** The file storage: the purged items' files go too. */
  storage?: Storage
  now?: Date
}

const retentionLimit = (now: Date) => new Date(now.getTime() - TRASH_RETENTION_DAYS * 86_400_000)

/**
 * Removes files from the storage once the database no longer knows them. After
 * the commit: a failure leaves unreachable bytes behind, never a row without its file.
 */
async function removeAll(storage: Storage | undefined, keys: string[]) {
  if (!storage) return
  for (const key of keys) {
    await storage.remove(key).catch((error: unknown) => {
      console.error('could not remove from the storage', key, error)
    })
  }
}

/**
 * Deletes for good the projects left in the trash longer than TRASH_RETENTION_DAYS,
 * with their phases, team and files (cascade, and their folder on the storage).
 * Each one leaves an audit entry, written in the same transaction: no deletion
 * without its trace. Run every night by the worker. Returns how many projects
 * were deleted.
 */
export async function purgeTrashedProjects(
  db: Database,
  { storage, now = new Date() }: PurgeOptions = {},
) {
  const limit = retentionLimit(now)
  const keys: string[] = []
  const count = await db.transaction(async (tx) => {
    const due = await tx
      .select({
        id: schema.project.id,
        organizationId: schema.project.organizationId,
        name: schema.project.name,
        code: schema.project.code,
        deletedAt: schema.project.deletedAt,
        deletedBy: schema.project.deletedBy,
        filesDir: schema.project.filesDir,
      })
      .from(schema.project)
      .where(and(isNotNull(schema.project.deletedAt), lte(schema.project.deletedAt, limit)))
      .for('update')
    if (due.length === 0) return 0

    await tx.insert(schema.auditLog).values(
      due.map((project) => ({
        action: 'project.purged' as const,
        organizationId: project.organizationId,
        // The system, not a person: the retention period ran out.
        actorId: null,
        targetType: 'project',
        targetId: project.id,
        metadata: {
          name: project.name,
          code: project.code,
          deletedAt: project.deletedAt?.toISOString(),
          deletedBy: project.deletedBy,
        },
      })),
    )
    await tx.delete(schema.project).where(
      inArray(
        schema.project.id,
        due.map((project) => project.id),
      ),
    )
    for (const project of due) if (project.filesDir) keys.push(projectKey(project.filesDir))
    return due.length
  })
  await removeAll(storage, keys)
  return count
}

/**
 * Deletes for good the files and folders left in a project's trash longer than
 * TRASH_RETENTION_DAYS, with their versions; a folder takes what it holds. Each
 * one leaves an audit entry in the same transaction. Returns how many items went.
 */
export async function purgeTrashedFiles(
  db: Database,
  { storage, now = new Date() }: PurgeOptions = {},
) {
  const limit = retentionLimit(now)
  const keys: string[] = []
  const count = await db.transaction(async (tx) => {
    const [files, folders] = await Promise.all([
      tx
        .select({ file: schema.projectFile, dir: schema.project.filesDir })
        .from(schema.projectFile)
        .innerJoin(schema.project, eq(schema.project.id, schema.projectFile.projectId))
        .where(
          and(isNotNull(schema.projectFile.deletedAt), lte(schema.projectFile.deletedAt, limit)),
        )
        .for('update'),
      tx
        .select({ folder: schema.projectFolder, dir: schema.project.filesDir })
        .from(schema.projectFolder)
        .innerJoin(schema.project, eq(schema.project.id, schema.projectFolder.projectId))
        .where(
          and(
            isNotNull(schema.projectFolder.deletedAt),
            lte(schema.projectFolder.deletedAt, limit),
          ),
        )
        .for('update'),
    ])
    if (files.length === 0 && folders.length === 0) return 0

    for (const { file, dir } of files) {
      if (dir) keys.push(trashItemKey(dir, file.id), versionsKey(dir, file.id))
    }
    // What a folder holds goes with it (cascade): its files' versions and own trash too.
    for (const { folder, dir } of folders) {
      if (!dir) continue
      keys.push(trashItemKey(dir, folder.id))
      const projectFolders = await tx
        .select({ id: schema.projectFolder.id, parentId: schema.projectFolder.parentId })
        .from(schema.projectFolder)
        .where(eq(schema.projectFolder.projectId, folder.projectId))
      const inside = [
        ...subtreeIds(
          projectFolders.map((f) => ({ ...f, name: '', kind: null, deletedAt: null })),
          folder.id,
        ),
      ]
      const held = await tx
        .select({ id: schema.projectFile.id })
        .from(schema.projectFile)
        .where(inArray(schema.projectFile.folderId, inside))
      for (const { id } of held) keys.push(trashItemKey(dir, id), versionsKey(dir, id))
    }

    await tx.insert(schema.auditLog).values([
      ...files.map(({ file }) => ({
        action: 'file.purged' as const,
        organizationId: file.organizationId,
        actorId: null,
        targetType: 'project',
        targetId: file.projectId,
        metadata: { fileId: file.id, name: file.name, deletedAt: file.deletedAt?.toISOString() },
      })),
      ...folders.map(({ folder }) => ({
        action: 'folder.purged' as const,
        organizationId: folder.organizationId,
        actorId: null,
        targetType: 'project',
        targetId: folder.projectId,
        metadata: {
          folderId: folder.id,
          name: folder.name,
          deletedAt: folder.deletedAt?.toISOString(),
        },
      })),
    ])
    if (files.length > 0) {
      await tx.delete(schema.projectFile).where(
        inArray(
          schema.projectFile.id,
          files.map(({ file }) => file.id),
        ),
      )
    }
    if (folders.length > 0) {
      await tx.delete(schema.projectFolder).where(
        inArray(
          schema.projectFolder.id,
          folders.map(({ folder }) => folder.id),
        ),
      )
    }
    return files.length + folders.length
  })
  await removeAll(storage, keys)
  return count
}
