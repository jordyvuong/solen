import { Card } from '@repo/ui/components/card'
import { Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { Section } from '#components/page'
import type { CalendarData } from '#lib/calendar'

const time = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })
const hoursOf = (date: Date) => date.getHours() + date.getMinutes() / 60

/** Today's meetings on an 8 h – 19 h line (wider if one falls outside), with "now". */
export function DayAgenda({
  meetings,
  projectNames,
}: {
  meetings: CalendarData['meetings']
  projectNames: Map<string, string>
}) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])

  const events = meetings.map((meeting) => {
    const start = new Date(meeting.startsAt)
    const end = new Date(meeting.endsAt)
    const from = hoursOf(start)
    // A meeting past midnight stops at the end of the line.
    return {
      ...meeting,
      start,
      end,
      from,
      to: end.getDate() === start.getDate() ? hoursOf(end) : 24,
    }
  })
  const first = Math.floor(Math.min(8, ...events.map((e) => e.from)))
  const last = Math.ceil(Math.max(19, ...events.map((e) => e.to)))
  // Shares of the card's height: the list beside it sets the row's.
  const at = (hour: number) => `${((hour - first) / (last - first)) * 100}%`

  return (
    <Section
      title="Ma journée"
      aside={
        <Link to="/calendrier" className="text-[13px] text-muted-foreground hover:text-foreground">
          Calendrier
        </Link>
      }
    >
      <Card className="flex-1 px-4 py-4">
        {events.length === 0 ? (
          <p className="m-auto text-[13px] text-muted-foreground">Aucune réunion aujourd’hui.</p>
        ) : (
          <div className="relative my-2 min-h-80 flex-1">
            {Array.from({ length: last - first + 1 }, (_, index) => (
              <div
                key={index}
                aria-hidden
                className="absolute inset-x-0 flex -translate-y-1/2 items-center gap-2"
                style={{ top: at(first + index) }}
              >
                <span className="num w-10 text-[11px] text-subtle">
                  {String(first + index).padStart(2, '0')}:00
                </span>
                <span className="h-px flex-1 bg-foreground/5" />
              </div>
            ))}
            <ul aria-label="Réunions du jour">
              {events.map((event) => (
                <li
                  key={event.id}
                  className="absolute right-0 left-12 min-h-9"
                  style={{
                    top: at(event.from),
                    height: `${((event.to - event.from) / (last - first)) * 100}%`,
                  }}
                >
                  <Link
                    to="/projets/$projectId/comptes-rendus"
                    params={{ projectId: event.projectId }}
                    search={{ reunion: event.id }}
                    className="block h-full overflow-hidden rounded-lg bg-violet-500/16 px-3 py-0.5 hover:bg-violet-500/24"
                  >
                    <span className="block truncate text-[13px] font-semibold text-violet-300">
                      {event.title}
                    </span>
                    <span className="num block truncate text-xs text-muted-foreground">
                      {time.format(event.start)} · {projectNames.get(event.projectId)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {hoursOf(now) >= first && hoursOf(now) <= last ? (
              <div
                aria-hidden
                className="absolute right-0 left-11 h-0.5 bg-destructive"
                style={{ top: at(hoursOf(now)) }}
              />
            ) : null}
          </div>
        )}
      </Card>
    </Section>
  )
}
