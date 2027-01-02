import type { BackupHealth } from '@repo/core'
import { queryOptions } from '@tanstack/react-query'
import { api } from './api'

export interface BackupRun {
  id: string
  startedAt: string
  finishedAt: string
  succeeded: boolean
  sizeBytes: number | null
  error: string | null
}

/** What GET /api/backups says (ADR 0012), to administrators only. */
export interface BackupsView {
  health: BackupHealth
  /** The machine the backups are sent to, when it can be read from the repository. */
  host: string | null
  keep: { daily: number; weekly: number; monthly: number }
  /** Where the files are when they are not on the server, so not in the backup. */
  externalFiles: 's3' | 'webdav' | null
  /** Newest first. */
  runs: BackupRun[]
}

export const backupsQuery = queryOptions({
  queryKey: ['organization', 'backups'],
  queryFn: () => api<BackupsView>('/backups'),
})

export const BACKUP_GUIDE_URL =
  'https://github.com/jordyvuong/solen/blob/main/docs/installation.md#sauvegarder-et-restaurer'
