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

/**
 * The machine an SFTP repository sends to (`sftp:user@host:path` or
 * `sftp://user@host:port/path`): what can be shown, without account or path.
 */
export function backupHost(repository: string): string | null {
  const match =
    /^sftp:\/\/(?:[^@/]*@)?(\[[^\]]+\]|[^:/]+)/.exec(repository) ??
    /^sftp:(?:[^@:/]*@)?(\[[^\]]+\]|[^:/]+):/.exec(repository)
  return match?.[1] ?? null
}
