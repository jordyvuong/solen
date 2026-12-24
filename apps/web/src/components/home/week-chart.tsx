import { Card } from '@repo/ui/components/card'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@repo/ui/components/empty'
import { cn } from '@repo/ui/lib/utils'
import { CalendarDays } from 'lucide-react'
import { Section } from '#components/page'

const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', timeZone: 'UTC' })

/** The week's tasks: finished (solid) and still due (hatched, dashed). */
export function WeekChart({
  week,
  today,
}: {
  week: { day: string; done: number; planned: number }[]
  today: string
}) {
  const max = Math.max(...week.map((d) => d.done + d.planned), 3)
  // Shares of the column (less its figure), which takes the card's height.
  const share = (count: number) => `calc((100% - 24px) * ${count / max})`
  const done = week.reduce((sum, d) => sum + d.done, 0)
  const planned = week.reduce((sum, d) => sum + d.planned, 0)
  return (
    <Section
      title="Ma semaine"
      aside={
        done + planned > 0 ? (
          <span className="num text-[13px] text-muted-foreground">
            {done} faite{done > 1 ? 's' : ''} · {planned} à venir
          </span>
        ) : null
      }
    >
      {done + planned === 0 ? (
        <Card className="flex-1 justify-center">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CalendarDays />
              </EmptyMedia>
              <EmptyTitle>Rien cette semaine</EmptyTitle>
              <EmptyDescription>
                Les tâches terminées et celles qui arrivent à échéance rempliront vos jours.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </Card>
      ) : (
        <Card className="flex-1 px-5 py-4">
          <ul
            className="grid min-h-36 flex-1 gap-3.5"
            style={{ gridTemplateColumns: `repeat(${week.length}, 1fr)` }}
          >
            {week.map((entry) => (
              <li key={entry.day} className="flex flex-col gap-1 text-center">
                <span aria-hidden className="flex flex-1 flex-col justify-end gap-1">
                  {/* Nothing that day: a mark at the foot, unlike the hatched "planned". */}
                  {entry.done + entry.planned === 0 ? (
                    <span className="h-1 flex-none rounded-full bg-foreground/10" />
                  ) : (
                    <span className="num text-xs text-muted-foreground">
                      {entry.done + entry.planned}
                    </span>
                  )}
                  {entry.planned > 0 ? (
                    <span
                      className="hatch flex-none rounded-md border border-dashed border-foreground/20"
                      style={{ height: share(entry.planned) }}
                    />
                  ) : null}
                  {entry.done > 0 ? (
                    <span
                      className="flex-none rounded-md bg-success"
                      style={{ height: share(entry.done) }}
                    />
                  ) : null}
                </span>
                <span
                  aria-hidden
                  className={cn(
                    'text-xs',
                    entry.day === today ? 'font-semibold' : 'text-muted-foreground',
                  )}
                >
                  {entry.day === today
                    ? 'Auj.'
                    : weekday.format(new Date(`${entry.day}T12:00:00Z`)).replace('.', '')}
                </span>
                <span className="sr-only">
                  {weekday.format(new Date(`${entry.day}T12:00:00Z`))} : {entry.done} faites,{' '}
                  {entry.planned} à venir
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </Section>
  )
}
