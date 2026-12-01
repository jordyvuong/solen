import { storageKey, versionKey, type FolderNode } from '@repo/core'
import { StorageNotFoundError } from '@repo/storage'
import { and, eq, sql } from 'drizzle-orm'
import type { Database } from './index'
import * as schema from './schema/index'
import type { StorageResolver } from './storages'

/** One stored object the database knows: where it is, and what it must contain. */
interface Item {
  versionId: string
  key: string
  size: number
  sha256: string
}

/** How often the progress is written, in files (and at least every two seconds). */
const PROGRESS_EVERY = 20
const PROGRESS_EVERY_MS = 2000

/**
 * Everything the database says is on an organization's storage: every version of
 * every file, trashed ones included, each with its key and fingerprint. Keys are
 * computed as the API does (`storageKey`, `versionKey`), never stored.
 */
export async function listStoredItems(db: Pick<Database, 'select'>, organizationId: string) {
  const [versions, folders] = await Promise.all([
    db
      .select({
        versionId: schema.fileVersion.id,
        number: schema.fileVersion.number,
        versionName: schema.fileVersion.name,
        size: schema.fileVersion.size,
        sha256: schema.fileVersion.sha256,
        file: schema.projectFile,
        dir: schema.project.filesDir,
      })
      .from(schema.fileVersion)
      .innerJoin(schema.projectFile, eq(schema.projectFile.id, schema.fileVersion.fileId))
      .innerJoin(schema.project, eq(schema.project.id, schema.projectFile.projectId))
      .where(eq(schema.fileVersion.organizationId, organizationId)),
    db
      .select({
        id: schema.projectFolder.id,
        projectId: schema.projectFolder.projectId,
        parentId: schema.projectFolder.parentId,
        name: schema.projectFolder.name,
        kind: schema.projectFolder.kind,
        deletedAt: schema.projectFolder.deletedAt,
      })
      .from(schema.projectFolder)
      .where(eq(schema.projectFolder.organizationId, organizationId)),
  ])
  const trees = new Map<string, Map<string, FolderNode>>()
  for (const { projectId, ...folder } of folders) {
    const tree = trees.get(projectId) ?? new Map<string, FolderNode>()
    tree.set(folder.id, folder)
    trees.set(projectId, tree)
  }
  const items: Item[] = []
  for (const row of versions) {
    if (!row.dir) continue
    const tree = trees.get(row.file.projectId) ?? new Map<string, FolderNode>()
    items.push({
      versionId: row.versionId,
      // The current version is the file itself; older ones wait under .versions.
      key:
        row.number === row.file.version
          ? storageKey(row.dir, tree, row.file)
          : versionKey(row.dir, row.file.id, row.number, row.versionName),
      size: row.size,
      sha256: row.sha256,
    })
  }
  return items
}

/** The copy stopped: the old storage is still the one in use. */
export class StorageMigrationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StorageMigrationError'
  }
}

/** Audit entry written by the migration (the worker has no request: the person is the one who asked). */
type Audit = (entry: {
  action: 'storage.migrated' | 'storage.migration_failed'
  organizationId: string
  actorId: string | null
  metadata: Record<string, unknown>
}) => Promise<void>

/**
 * Copies every file of an organization from its active storage to the one it is
 * moving to (`target_*` of its `organization_storage` row), checking each one's
 * SHA-256 against the database. Then the target becomes the active storage and the
 * version is raised. On any failure the active storage stays as it was (and keeps
 * all its files: nothing is ever deleted from the old storage), and the reason is
 * written on the row.
 *
 * Idempotent: running it again after a crash copies everything again over what is there.
 */
export async function migrateOrganizationStorage(
  db: Database,
  storages: StorageResolver,
  organizationId: string,
  { startedBy = null }: { startedBy?: string | null } = {},
) {
  const [row] = await db
    .select()
    .from(schema.organizationStorage)
    .where(eq(schema.organizationStorage.organizationId, organizationId))
  if (!row || row.status !== 'migrating' || !row.targetDriver || !row.targetConfig) return 'idle'

  const where = eq(schema.organizationStorage.organizationId, organizationId)
  const audit: Audit = async (entry) => {
    await db.insert(schema.auditLog).values({
      ...entry,
      actorEmail: null,
      targetType: 'organization',
      targetId: organizationId,
    })
  }
  const from = { driver: row.driver, config: row.config }
  const to = { driver: row.targetDriver, config: row.targetConfig }

  try {
    const source = await storages.forOrganization(organizationId)
    const target = storages.build(organizationId, {
      driver: row.targetDriver,
      config: row.targetConfig,
      secret: row.targetSecret,
    })
    const items = await listStoredItems(db, organizationId)
    const totalBytes = items.reduce((sum, item) => sum + item.size, 0)
    await db
      .update(schema.organizationStorage)
      .set({
        totalFiles: items.length,
        totalBytes,
        progressFiles: 0,
        progressBytes: 0,
        error: null,
      })
      .where(where)

    let files = 0
    let bytes = 0
    let reportedAt = Date.now()
    for (const item of items) {
      let stream
      try {
        stream = await source.read(item.key)
      } catch (error) {
        // Purged or deleted since the list was made: nothing to copy.
        if (error instanceof StorageNotFoundError && !(await stillKnown(db, item.versionId))) {
          continue
        }
        throw error
      }
      const written = await target.write(item.key, stream)
      if (written.sha256 !== item.sha256) {
        throw new StorageMigrationError(`The copy of ${item.key} does not match its fingerprint`)
      }
      files += 1
      bytes += item.size
      if (files % PROGRESS_EVERY === 0 || Date.now() - reportedAt >= PROGRESS_EVERY_MS) {
        reportedAt = Date.now()
        await db
          .update(schema.organizationStorage)
          .set({ progressFiles: files, progressBytes: bytes })
          .where(where)
      }
    }

    await db
      .update(schema.organizationStorage)
      .set({
        driver: row.targetDriver,
        config: row.targetConfig,
        secret: row.targetSecret,
        targetDriver: null,
        targetConfig: null,
        targetSecret: null,
        version: sql`${schema.organizationStorage.version} + 1`,
        status: 'active',
        progressFiles: files,
        progressBytes: bytes,
        error: null,
      })
      .where(and(where, eq(schema.organizationStorage.status, 'migrating')))
    await audit({
      action: 'storage.migrated',
      organizationId,
      actorId: startedBy,
      metadata: { from, to, files, bytes },
    })
    return 'migrated'
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    await db
      .update(schema.organizationStorage)
      .set({
        status: 'active',
        targetDriver: null,
        targetConfig: null,
        targetSecret: null,
        error: reason.slice(0, 500),
      })
      .where(where)
    await audit({
      action: 'storage.migration_failed',
      organizationId,
      actorId: startedBy,
      metadata: { from, to, reason: reason.slice(0, 500) },
    })
    return 'failed'
  }
}

async function stillKnown(db: Pick<Database, 'select'>, versionId: string) {
  const [row] = await db
    .select({ id: schema.fileVersion.id })
    .from(schema.fileVersion)
    .where(eq(schema.fileVersion.id, versionId))
  return Boolean(row)
}
