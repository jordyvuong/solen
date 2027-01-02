import { backupHealth, backupHost, canManageOrganization } from '@repo/core'
import { recentBackupRuns, schema, type Database, type StorageResolver } from '@repo/db'
import { eq } from 'drizzle-orm'
import { Router } from 'express'
import { HttpError } from '../http/errors'
import { activeRole, sessionOf } from '../http/session'

/** The scheduled backup as the host set it up (deploy/.env). Never its password. */
export interface BackupSettings {
  repository?: string
  keep: { daily: number; weekly: number; monthly: number }
}

/**
 * Whether the installation is backed up off the server, for the administrators (ADR
 * 0012). Read only: nothing here can delete, fetch or restore a backup.
 */
export function backupsRouter({
  db,
  settings,
  storages,
}: {
  db: Database
  settings: BackupSettings
  storages?: StorageResolver
}) {
  const router = Router()

  /** Files kept on S3 or WebDAV are not on the server's disk: the backup leaves them out. */
  async function externalFiles(organizationId: string) {
    let driver = storages?.host.imposed?.driver
    if (!driver) {
      const [row] = await db
        .select({ driver: schema.organizationStorage.driver })
        .from(schema.organizationStorage)
        .where(eq(schema.organizationStorage.organizationId, organizationId))
      driver = row?.driver
    }
    return driver === 's3' || driver === 'webdav' ? driver : null
  }

  router.get('/', async (_req, res) => {
    const { organizationId, role } = await activeRole(db, sessionOf(res))
    if (!canManageOrganization(role)) throw new HttpError(403, 'forbidden')

    const { repository, keep } = settings
    const runs = await recentBackupRuns(db)
    res.json({
      health: backupHealth({
        configured: Boolean(repository),
        lastRun: runs[0] ?? null,
        now: new Date(),
      }),
      host: repository ? backupHost(repository) : null,
      keep,
      externalFiles: await externalFiles(organizationId),
      runs,
    })
  })

  return router
}
