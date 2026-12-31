/** The time zone a page says it is in, if the server knows it; UTC otherwise. */
export function knownZone(zone: unknown): string {
  if (typeof zone !== 'string' || zone.length === 0 || zone.length > 64) return 'UTC'
  try {
    return new Intl.DateTimeFormat('fr-FR', { timeZone: zone }).resolvedOptions().timeZone
  } catch {
    return 'UTC'
  }
}
