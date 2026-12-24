import { buttonVariants } from '@repo/ui/components/button'
import { Card } from '@repo/ui/components/card'
import { Link } from '@tanstack/react-router'
import { ApprovalIcon } from '#components/icons'
import { Section } from '#components/page'
import { awaitingTitle, type AwaitingGate } from '#lib/gates'
import { formatDay } from '#lib/projects'

/** "il y a 2 h", "le 6 janv.". */
function ago(iso: string) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
  if (minutes < 1) return 'à l’instant'
  if (minutes < 60) return `il y a ${minutes} min`
  if (minutes < 24 * 60) return `il y a ${Math.round(minutes / 60)} h`
  return `le ${formatDay(iso.slice(0, 10))}`
}

/** The decisions awaiting the user, oldest first. */
export function AwaitingList({ awaiting }: { awaiting: AwaitingGate[] }) {
  return (
    <div id="a-decider">
      <Section title="À décider">
        <Card className="gap-0 overflow-hidden py-0">
          <ul aria-label="Décisions en attente">
            {awaiting.map((gate, index) => (
              <li
                key={gate.id}
                className={`flex items-center gap-3.5 px-[18px] py-3.5 hover:bg-foreground/[0.025] ${index > 0 ? 'border-t' : ''}`}
              >
                <ApprovalIcon className="size-5 flex-none text-info" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{awaitingTitle(gate)}</div>
                  <div className="truncate text-[13px] text-muted-foreground">
                    {gate.projectName}
                    {gate.requesterName ? ` · ${gate.requesterName}, ${ago(gate.createdAt)}` : ''}
                    {gate.kind === 'phase' && gate.criteria.total > 0 ? (
                      <>
                        {' · '}
                        <span
                          className={
                            gate.criteria.done === gate.criteria.total
                              ? 'text-success-soft'
                              : 'text-warning-soft'
                          }
                        >
                          {gate.criteria.done} critère{gate.criteria.done > 1 ? 's' : ''} sur{' '}
                          {gate.criteria.total}
                        </span>
                      </>
                    ) : null}
                  </div>
                </div>
                <Link
                  {...(gate.kind === 'spec'
                    ? {
                        to: '/projets/$projectId/cahier-des-charges' as const,
                        params: { projectId: gate.projectId },
                        search: { version: gate.id },
                      }
                    : {
                        to: '/projets/$projectId/validations/$gateId' as const,
                        params: { projectId: gate.projectId, gateId: gate.id },
                      })}
                  className={buttonVariants({ size: 'sm' })}
                >
                  Examiner
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </Section>
    </div>
  )
}
