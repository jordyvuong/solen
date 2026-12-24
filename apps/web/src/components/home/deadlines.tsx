import { Button } from '@repo/ui/components/button'
import { Card } from '@repo/ui/components/card'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { Section } from '#components/page'

const day = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', timeZone: 'UTC' })
const month = new Intl.DateTimeFormat('fr-FR', { month: 'short', timeZone: 'UTC' })
const CAP = 5

export interface Deadline {
  id: string
  date: string
  projectId: string
  title: string
  missing: number
}

/** Phases and projects due within thirty days. */
export function Deadlines({ items }: { items: Deadline[] }) {
  const [all, setAll] = useState(false)
  const hidden = all ? 0 : items.length - CAP
  return (
    <Section title="Échéances à 30 jours">
      <Card className="gap-0 overflow-hidden py-1.5">
        {items.length === 0 ? (
          <p className="py-2.5 text-center text-[13px] text-muted-foreground">
            Rien d’ici 30 jours.
          </p>
        ) : (
          <ul aria-label="Échéances à 30 jours">
            {items.slice(0, all ? items.length : CAP).map((item) => {
              const date = new Date(`${item.date}T12:00:00Z`)
              return (
                <li key={item.id}>
                  <Link
                    to="/projets/$projectId"
                    params={{ projectId: item.projectId }}
                    className="flex min-h-14 items-center gap-3.5 px-4 py-2 hover:bg-foreground/[0.025]"
                  >
                    <span className="num w-9 flex-none text-center">
                      <span className="block text-base leading-5 font-semibold">
                        {day.format(date)}
                      </span>
                      <span className="block text-[11px] text-muted-foreground">
                        {month.format(date)}
                      </span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{item.title}</span>
                      {item.missing > 0 ? (
                        <span className="num block text-xs text-warning-soft">
                          {item.missing} critère{item.missing > 1 ? 's' : ''} manquant
                          {item.missing > 1 ? 's' : ''}
                        </span>
                      ) : null}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
        {hidden > 0 ? (
          <Button
            variant="ghost"
            size="sm"
            className="mx-2 self-start"
            onClick={() => setAll(true)}
          >
            {hidden === 1 ? 'Voir l’autre' : `Voir les ${hidden} autres`}
          </Button>
        ) : null}
      </Card>
    </Section>
  )
}
