/** Share of a disk in use from which the settings warn (cahier des charges: alerte à 80 %). */
export const DISK_ALERT_RATIO = 0.8

/** Whether a disk is full enough to warn: `free` and `total` in bytes. */
export function isDiskNearlyFull(total: number, free: number) {
  return total > 0 && (total - free) / total >= DISK_ALERT_RATIO
}

/**
 * A migration that has not reported progress for this long is taken for stuck
 * (the worker stopped): the admin may resume it from the settings.
 */
export const STORAGE_MIGRATION_STALE_MS = 5 * 60_000
