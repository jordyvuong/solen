/**
 * The scheduled backup (ADR 0012): whether it can be relied on, from the last run
 * recorded.
 */

/** A nightly run is expected: past this, one was missed. */
export const BACKUP_SILENT_AFTER_HOURS = 26

/** `off`: none is set up. `silent`: none has run lately. `failed`: the last one did. */
export type BackupHealth = 'off' | 'silent' | 'failed' | 'ok'

export function backupHealth({
  configured,
  lastRun,
  now,
}: {
  configured: boolean
  lastRun: { finishedAt: Date; succeeded: boolean } | null
  now: Date
}): BackupHealth {
  if (!configured) return 'off'
  const age = lastRun ? now.getTime() - lastRun.finishedAt.getTime() : Infinity
  if (age > BACKUP_SILENT_AFTER_HOURS * 3_600_000) return 'silent'
  return lastRun!.succeeded ? 'ok' : 'failed'
}
