// Days of a calendar, as ISO dates ("2026-12-18"): no time zone to get wrong.

const DAY = 86_400_000

const toTime = (iso: string) => Date.parse(`${iso}T00:00:00Z`)
const toIso = (time: number) => new Date(time).toISOString().slice(0, 10)

export function addDays(iso: string, days: number) {
  return toIso(toTime(iso) + days * DAY)
}

/** The Monday of the day's week. */
export function startOfWeek(iso: string) {
  return addDays(iso, -((new Date(toTime(iso)).getUTCDay() + 6) % 7))
}

export function weekDays(iso: string) {
  const monday = startOfWeek(iso)
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index))
}

/** The same day some months away, or the last one of a shorter month (31 Jan → 28 Feb). */
export function addMonths(iso: string, months: number) {
  const date = new Date(toTime(iso))
  const target = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1)
  const next = new Date(target)
  const last = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate()
  next.setUTCDate(Math.min(date.getUTCDate(), last))
  return toIso(next.getTime())
}

/** The whole weeks that show the day's month, from a Monday to a Sunday. */
export function monthGrid(iso: string) {
  const first = `${iso.slice(0, 7)}-01`
  const last = addDays(addMonths(first, 1), -1)
  const days: string[] = []
  for (let day = startOfWeek(first); day <= addDays(startOfWeek(last), 6); day = addDays(day, 1)) {
    days.push(day)
  }
  return days
}

/** The day of a moment where the reader is. */
export function localDay(date: Date) {
  const two = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

/** A meeting moved to another day: same time of day where the reader is, same length. */
export function moveToDay(startsAt: Date, endsAt: Date, day: string) {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number]
  const start = new Date(startsAt)
  start.setFullYear(year, month - 1, date)
  return {
    startsAt: start,
    endsAt: new Date(start.getTime() + (endsAt.getTime() - startsAt.getTime())),
  }
}
