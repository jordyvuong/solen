import { projectKey, subtreeIds, TRASH_RETENTION_DAYS, trashItemKey, versionsKey } from '@repo/core'
import { and, eq, inArray, isNotNull, lte, sql, type SQL } from 'drizzle-orm'
import type { Database } from './index'
import * as schema from './schema/index'
import type { StorageResolver } from './storages'

interface PurgeOptions {
  /** The file storages: the purged items' files go too. */
  storages?: StorageResolver
  now?: Date
}

/** Organizations whose files are being moved to another storage: nothing of theirs is purged meanwhile. */
async function migratingOrganizations(tx: Pick<Database, 'select'>) {
  const rows = await tx
    .select({ id: schema.organizationStorage.organizationId })
    .from(schema.organizationStorage)
    .where(eq(schema.organizationStorage.status, 'migrating'))
  return new Set(rows.map((row) => row.id))
}

/**
 * What a deletion may touch: a person's deletion refuses while the storage of
 * their organization is being migrated (409), the nightly purge skips those organizations.
 */
async function deletable<T extends { organizationId: string }>(
  tx: Pick<Database, 'select'>,
  storages: StorageResolver | undefined,
  deleter: Deleter | undefined,
  rows: T[],
): Promise<T[]> {
  if (deleter) {
    await storages?.assertWritable(tx, deleter.organizationId)
    return rows
  }
  const busy = await migratingOrganizations(tx)
  return busy.size === 0 ? rows : rows.filter((row) => !busy.has(row.organizationId))
}

/** A key to remove, and whose storage it is on. */
interface Removal {
  organizationId: string
  key: string
}

/** Who deletes for good, now, from the trash (the nightly purge has no one). */
export interface Deleter {
  organizationId: string
  userId: string
  email: string
  ipAddress?: string | null
  userAgent?: string | null
}

/** The audit fields of a deletion: the person, or the system when the retention ran out. */
function by(deleter: Deleter | undefined) {
  return deleter
    ? {
        actorId: deleter.userId,
        actorEmail: deleter.email.toLowerCase(),
        ipAddress: deleter.ipAddress ?? null,
        userAgent: deleter.userAgent ?? null,
      }
    : // The system, not a person: the retention period ran out.
      { actorId: null }
}

const retentionLimit = (now: Date) => new Date(now.getTime() - TRASH_RETENTION_DAYS * 86_400_000)

/**
 * Removes files from the storage once the database no longer knows them. After
 * the commit: a failure leaves unreachable bytes behind, never a row without its file.
 */
async function removeAll(storages: StorageResolver | undefined, removals: Removal[]) {
  if (!storages) return
  for (const { organizationId, key } of removals) {
    try {
      await (await storages.forOrganization(organizationId)).remove(key)
    } catch (error) {
      console.error('could not remove from the storage', key, error)
    }
  }
}

/**
 * Deletes for good the projects left in the trash longer than TRASH_RETENTION_DAYS,
 * with their phases, team and files (cascade, and their folder on the storage).
 * Each one leaves an audit entry, written in the same transaction: no deletion
 * without its trace. Run every night by the worker. Returns how many projects
 * were deleted.
 */
export function purgeTrashedProjects(
  db: Database,
  { storages, now = new Date() }: PurgeOptions = {},
) {
  return deleteTrashedProjects(db, {
    storages,
    where: lte(schema.project.deletedAt, retentionLimit(now)),
  })
}

/**
 * Deletes for good, now, projects of the trash that a person picked: logged as
 * `project.erased` with who did it.
 */
export function deleteProjectsNow(
  db: Database,
  { storages, ids, deleter }: { storages?: StorageResolver; ids: string[]; deleter: Deleter },
) {
  if (ids.length === 0) return Promise.resolve(0)
  return deleteTrashedProjects(db, {
    storages,
    deleter,
    where: and(
      inArray(schema.project.id, ids),
      eq(schema.project.organizationId, deleter.organizationId),
    ),
  })
}

async function deleteTrashedProjects(
  db: Database,
  {
    storages,
    where,
    deleter,
  }: { storages?: StorageResolver; where: SQL | undefined; deleter?: Deleter },
) {
  const keys: Removal[] = []
  const count = await db.transaction(async (tx) => {
    const selected = await tx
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
      .where(and(isNotNull(schema.project.deletedAt), where))
      .for('update')
    const due = await deletable(tx, storages, deleter, selected)
    if (due.length === 0) return 0

    await tx.insert(schema.auditLog).values(
      due.map((project) => ({
        action: deleter ? ('project.erased' as const) : ('project.purged' as const),
        organizationId: project.organizationId,
        ...by(deleter),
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
    for (const project of due) {
      if (project.filesDir) {
        keys.push({ organizationId: project.organizationId, key: projectKey(project.filesDir) })
      }
    }
    return due.length
  })
  await removeAll(storages, keys)
  return count
}

/**
 * Files and folders of the trash that cannot be erased: a version of the cahier des charges,
 * approved or waiting, holds one of the files (or the folder does).
 */
export async function heldInTrash(
  db: Pick<Database, 'select'>,
  { fileIds, folderIds }: { fileIds: string[]; folderIds: string[] },
) {
  const held = { files: new Set<string>(), folders: new Set<string>() }
  if (fileIds.length === 0 && folderIds.length === 0) return held
  const rows = await db
    .select({
      fileId: schema.projectFile.id,
      folderId: schema.projectFile.folderId,
      projectId: schema.projectFile.projectId,
    })
    .from(schema.documentVersionFile)
    .innerJoin(
      schema.documentVersion,
      eq(schema.documentVersion.id, schema.documentVersionFile.versionId),
    )
    .innerJoin(schema.projectFile, eq(schema.projectFile.id, schema.documentVersionFile.fileId))
    .where(inArray(schema.documentVersion.status, ['pending', 'approved']))
  if (rows.length === 0) return held
  const wanted = new Set(fileIds)
  for (const row of rows) if (wanted.has(row.fileId)) held.files.add(row.fileId)
  if (folderIds.length === 0) return held
  const folders = await db
    .select({ id: schema.projectFolder.id, parentId: schema.projectFolder.parentId })
    .from(schema.projectFolder)
    .where(
      inArray(
        schema.projectFolder.projectId,
        rows.map((row) => row.projectId),
      ),
    )
  const parents = new Map(folders.map((folder) => [folder.id, folder.parentId]))
  const asked = new Set(folderIds)
  for (const row of rows) {
    for (let id = row.folderId; id; id = parents.get(id) ?? null) {
      if (asked.has(id)) held.folders.add(id)
    }
  }
  return held
}

/**
 * Deletes for good the files and folders left in a project's trash longer than
 * TRASH_RETENTION_DAYS, with their versions; a folder takes what it holds. Each
 * one leaves an audit entry in the same transaction. Returns how many items went.
 */
export function purgeTrashedFiles(db: Database, { storages, now = new Date() }: PurgeOptions = {}) {
  const limit = retentionLimit(now)
  return deleteTrashedFiles(db, {
    storages,
    files: lte(schema.projectFile.deletedAt, limit),
    folders: lte(schema.projectFolder.deletedAt, limit),
  })
}

/**
 * Deletes for good, now, files and folders of a project's trash that a person
 * picked (or all of it): logged as `file.erased` / `folder.erased` with who
 * did it. Only what is in the trash itself can go, never a live item.
 */
export function deleteFilesNow(
  db: Database,
  {
    storages,
    projectId,
    fileIds,
    folderIds,
    deleter,
  }: {
    storages?: StorageResolver
    projectId: string
    /** Null: everything in the project's trash. */
    fileIds: string[] | null
    folderIds: string[] | null
    deleter: Deleter
  },
) {
  const inProject = (
    column: typeof schema.projectFile.projectId | typeof schema.projectFolder.projectId,
  ) => eq(column, projectId)
  const none = sql`false`
  return deleteTrashedFiles(db, {
    storages,
    deleter,
    files: and(
      inProject(schema.projectFile.projectId),
      fileIds === null
        ? undefined
        : fileIds.length
          ? inArray(schema.projectFile.id, fileIds)
          : none,
    ),
    folders: and(
      inProject(schema.projectFolder.projectId),
      folderIds === null
        ? undefined
        : folderIds.length
          ? inArray(schema.projectFolder.id, folderIds)
          : none,
    ),
  })
}

async function deleteTrashedFiles(
  db: Database,
  {
    storages,
    files: whereFiles,
    folders: whereFolders,
    deleter,
  }: {
    storages?: StorageResolver
    files: SQL | undefined
    folders: SQL | undefined
    deleter?: Deleter
  },
) {
  const keys: Removal[] = []
  const count = await db.transaction(async (tx) => {
    const [selectedFiles, selectedFolders] = await Promise.all([
      tx
        .select({ file: schema.projectFile, dir: schema.project.filesDir })
        .from(schema.projectFile)
        .innerJoin(schema.project, eq(schema.project.id, schema.projectFile.projectId))
        .where(and(isNotNull(schema.projectFile.deletedAt), whereFiles))
        .for('update'),
      tx
        .select({ folder: schema.projectFolder, dir: schema.project.filesDir })
        .from(schema.projectFolder)
        .innerJoin(schema.project, eq(schema.project.id, schema.projectFolder.projectId))
        .where(and(isNotNull(schema.projectFolder.deletedAt), whereFolders))
        .for('update'),
    ])
    const allFiles = await deletable(
      tx,
      storages,
      deleter,
      selectedFiles.map((row) => ({ ...row, organizationId: row.file.organizationId })),
    )
    const allFolders = await deletable(
      tx,
      storages,
      deleter,
      selectedFolders.map((row) => ({ ...row, organizationId: row.folder.organizationId })),
    )
    // What a version of the cahier des charges holds stays, whoever asks.
    const kept = await heldInTrash(tx, {
      fileIds: allFiles.map((row) => row.file.id),
      folderIds: allFolders.map((row) => row.folder.id),
    })
    const files = allFiles.filter((row) => !kept.files.has(row.file.id))
    const folders = allFolders.filter((row) => !kept.folders.has(row.folder.id))
    if (files.length === 0 && folders.length === 0) return 0

    const remove = (organizationId: string, ...paths: string[]) => {
      for (const key of paths) keys.push({ organizationId, key })
    }
    for (const { file, dir } of files) {
      if (dir) remove(file.organizationId, trashItemKey(dir, file.id), versionsKey(dir, file.id))
    }
    // What a folder holds goes with it (cascade): its files' versions and own trash too.
    for (const { folder, dir } of folders) {
      if (!dir) continue
      remove(folder.organizationId, trashItemKey(dir, folder.id))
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
      for (const { id } of held) {
        remove(folder.organizationId, trashItemKey(dir, id), versionsKey(dir, id))
      }
    }

    await tx.insert(schema.auditLog).values([
      ...files.map(({ file }) => ({
        action: deleter ? ('file.erased' as const) : ('file.purged' as const),
        organizationId: file.organizationId,
        ...by(deleter),
        targetType: 'project',
        targetId: file.projectId,
        metadata: { fileId: file.id, name: file.name, deletedAt: file.deletedAt?.toISOString() },
      })),
      ...folders.map(({ folder }) => ({
        action: deleter ? ('folder.erased' as const) : ('folder.purged' as const),
        organizationId: folder.organizationId,
        ...by(deleter),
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
  await removeAll(storages, keys)
  return count
}

/** Tasks left in the trash longer than TRASH_RETENTION_DAYS, deleted for good every night. */
export function purgeTrashedTasks(db: Database, { now = new Date() }: { now?: Date } = {}) {
  return deleteTrashedTasks(db, { where: lte(schema.task.deletedAt, retentionLimit(now)) })
}

/** Tasks of the trash a person picked, deleted for good now: logged as `task.erased`. */
export function deleteTasksNow(
  db: Database,
  { ids, deleter }: { ids: string[]; deleter: Deleter },
) {
  if (ids.length === 0) return Promise.resolve(0)
  return deleteTrashedTasks(db, {
    deleter,
    where: and(
      inArray(schema.task.id, ids),
      eq(schema.task.organizationId, deleter.organizationId),
    ),
  })
}

async function deleteTrashedTasks(
  db: Database,
  { where, deleter }: { where: SQL | undefined; deleter?: Deleter },
) {
  return db.transaction(async (tx) => {
    const due = await tx
      .select({
        id: schema.task.id,
        organizationId: schema.task.organizationId,
        projectId: schema.task.projectId,
        number: schema.task.number,
        title: schema.task.title,
        deletedAt: schema.task.deletedAt,
        code: schema.project.code,
      })
      .from(schema.task)
      .innerJoin(schema.project, eq(schema.project.id, schema.task.projectId))
      .where(and(isNotNull(schema.task.deletedAt), where))
      .for('update', { of: schema.task })
    if (due.length === 0) return 0
    await tx.insert(schema.auditLog).values(
      due.map((task) => ({
        action: deleter ? ('task.erased' as const) : ('task.purged' as const),
        organizationId: task.organizationId,
        ...by(deleter),
        targetType: 'task',
        targetId: task.id,
        metadata: {
          projectId: task.projectId,
          key: `${task.code}-${task.number}`,
          title: task.title,
          deletedAt: task.deletedAt?.toISOString(),
        },
      })),
    )
    // Its sub-tasks, comments, activity and links go with it (cascade); its number stays used.
    await tx.delete(schema.task).where(
      inArray(
        schema.task.id,
        due.map((task) => task.id),
      ),
    )
    return due.length
  })
}

/** Meetings left in the trash longer than TRASH_RETENTION_DAYS, deleted for good every night. */
export function purgeTrashedMeetings(db: Database, { now = new Date() }: { now?: Date } = {}) {
  return deleteTrashedMeetings(db, { where: lte(schema.meeting.deletedAt, retentionLimit(now)) })
}

/** Meetings of the trash a person picked, deleted for good now: logged as `meeting.erased`. */
export function deleteMeetingsNow(
  db: Database,
  { ids, deleter }: { ids: string[]; deleter: Deleter },
) {
  if (ids.length === 0) return Promise.resolve(0)
  return deleteTrashedMeetings(db, {
    deleter,
    where: and(
      inArray(schema.meeting.id, ids),
      eq(schema.meeting.organizationId, deleter.organizationId),
    ),
  })
}

async function deleteTrashedMeetings(
  db: Database,
  { where, deleter }: { where: SQL | undefined; deleter?: Deleter },
) {
  return db.transaction(async (tx) => {
    const due = await tx
      .select()
      .from(schema.meeting)
      .where(and(isNotNull(schema.meeting.deletedAt), where))
      .for('update')
    if (due.length === 0) return 0
    await tx.insert(schema.auditLog).values(
      due.map((meeting) => ({
        action: deleter ? ('meeting.erased' as const) : ('meeting.purged' as const),
        organizationId: meeting.organizationId,
        ...by(deleter),
        targetType: 'meeting',
        targetId: meeting.id,
        metadata: {
          projectId: meeting.projectId,
          title: meeting.title,
          deletedAt: meeting.deletedAt?.toISOString(),
        },
      })),
    )
    // The meeting goes with its notes (cascade); the tasks made from its actions stay.
    await tx.delete(schema.document).where(
      inArray(
        schema.document.id,
        due.map((meeting) => meeting.documentId),
      ),
    )
    return due.length
  })
}
