import { buttonVariants } from '@repo/ui/components/button'
import { Card } from '@repo/ui/components/card'
import { Link } from '@tanstack/react-router'
import { ApprovalIcon } from '#components/icons'
import { Section } from '#components/page'
import { ago, awaitingTitle, examine, type AwaitingGate } from '#lib/gates'

/** The decisions awaiting the user, oldest first. */
export function AwaitingList({
  awaiting,
  title = 'À décider',
}: {
  awaiting: AwaitingGate[]
  title?: string
}) {
  return (
    <div id="a-decider">
      <Section title={title}>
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
                <Link {...examine(gate)} className={buttonVariants({ size: 'sm' })}>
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
