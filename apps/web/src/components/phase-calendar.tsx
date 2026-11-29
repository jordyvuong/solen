import { daysBetween, formatDay, phaseColor } from '#lib/projects'

const monthFormat = new Intl.DateTimeFormat('fr-FR', { month: 'short', timeZone: 'UTC' })

/** Space between two month names, in % of the width: below it they would overlap. */
const MIN_LABEL_GAP = 8

/**
 * Overview of the phases on a time line (Création mockup): one bar per phase on
 * hatching (the time ahead), month names underneath.
 */
export function PhaseCalendar({
  phases,
  projectEnd,
}: {
  phases: { name: string; startDate: string; endDate: string }[]
  /** The end set on the project, if any: a phase past it is pointed out. */
  projectEnd?: string | null
}) {
  const first = phases[0]
  const last = phases.at(-1)
  if (!first || !last) return null

  const start = first.startDate
  const end = projectEnd && projectEnd > last.endDate ? projectEnd : last.endDate
  const span = daysBetween(start, end) + 1
  const at = (iso: string) => `${(daysBetween(start, iso) / span) * 100}%`
  const weeks = Math.ceil(span / 7)
  const late = projectEnd ? phases.find((phase) => phase.endDate > projectEnd) : undefined

  const months: { label: string; at: number }[] = []
  for (let cursor = `${start.slice(0, 7)}-01`; cursor <= end;) {
    const position = cursor < start ? 0 : (daysBetween(start, cursor) / span) * 100
    const month = {
      label: capitalize(monthFormat.format(new Date(`${cursor}T00:00:00Z`))),
      at: position,
    }
    const previous = months.at(-1)
    if (!previous || position - previous.at >= MIN_LABEL_GAP) {
      months.push(month)
    } else if (previous.at === 0 && months.length === 1) {
      // A start late in the month: the next month's name, not the partial one.
      months[0] = month
    }
    const [year, monthNumber] = cursor.split('-').map(Number) as [number, number]
    cursor =
      monthNumber === 12
        ? `${year + 1}-01-01`
        : `${year}-${String(monthNumber + 1).padStart(2, '0')}-01`
  }

  const rowHeight = 14
  return (
    <section
      aria-label="Aperçu du calendrier"
      className="rounded-xl border bg-card px-4 pt-3.5 pb-3"
    >
      <div className="flex justify-between gap-3 text-[13px]">
        <span className="font-medium">Calendrier</span>
        <span className="num text-muted-foreground">
          {weeks} semaine{weeks > 1 ? 's' : ''} · fin le {formatDay(last.endDate)}
        </span>
      </div>
      <div
        aria-hidden
        className="hatch relative mt-3 rounded-lg"
        style={{ height: phases.length * rowHeight + 10 }}
      >
        {phases.map((phase, index) => (
          <div
            key={`${phase.name}-${index}`}
            className="absolute h-2.5 rounded-[5px]"
            style={{
              top: 6 + index * rowHeight,
              left: at(phase.startDate),
              width: `calc(${((daysBetween(phase.startDate, phase.endDate) + 1) / span) * 100}% - 3px)`,
              background: phaseColor(index),
            }}
          />
        ))}
      </div>
      <div aria-hidden className="relative mt-1.5 h-4">
        {months.map((month) => (
          <span
            key={month.at}
            className="absolute text-[11px] text-subtle"
            style={{ left: `${month.at}%` }}
          >
            {month.label}
          </span>
        ))}
      </div>
      {late ? (
        <p className="mt-2 text-xs text-warning">
          {late.name} finit après la date de fin du projet ({formatDay(projectEnd ?? '')}).
        </p>
      ) : null}
    </section>
  )
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1)
}
