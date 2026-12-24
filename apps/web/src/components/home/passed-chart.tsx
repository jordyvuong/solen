import { Card } from '@repo/ui/components/card'
import { cn } from '@repo/ui/lib/utils'
import { Section } from '#components/page'

const monthName = new Intl.DateTimeFormat('fr-FR', { month: 'short', timeZone: 'UTC' })

/** Phases passed month by month, this one brightest. */
export function PassedChart({ months }: { months: { month: string; count: number }[] }) {
  const total = months.reduce((sum, m) => sum + m.count, 0)
  const max = Math.max(...months.map((m) => m.count), 3)
  return (
    <Section
      title="Étapes franchies"
      aside={<span className="num text-[13px] text-muted-foreground">{total} en six mois</span>}
    >
      <Card className="px-5 py-4">
        {total === 0 ? (
          <p className="text-center text-[13px] text-muted-foreground">
            Aucune étape validée sur les six derniers mois.
          </p>
        ) : (
          <ul aria-label="Étapes franchies par mois" className="flex h-36 gap-3.5">
            {months.map(({ month, count }, index) => (
              <li key={month} className="flex min-w-0 flex-1 flex-col gap-1.5 text-center">
                <span className="flex flex-1 flex-col justify-end gap-1">
                  <span className="num text-xs text-muted-foreground">{count}</span>
                  <span
                    aria-hidden
                    className={cn(
                      'flex-none rounded-md',
                      count === 0
                        ? 'bg-foreground/10'
                        : index === months.length - 1
                          ? 'bg-success'
                          : 'bg-success/50',
                    )}
                    style={{ height: count === 0 ? 4 : `calc((100% - 24px) * ${count / max})` }}
                  />
                </span>
                <span className="text-xs text-muted-foreground first-letter:uppercase">
                  {monthName.format(new Date(`${month}-01T12:00:00Z`))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </Section>
  )
}
