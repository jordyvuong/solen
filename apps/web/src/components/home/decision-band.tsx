import { buttonVariants } from '@repo/ui/components/button'
import { Card } from '@repo/ui/components/card'
import { Link, useNavigate } from '@tanstack/react-router'
import { useEnter } from '#lib/use-enter'
import { Shortcut } from '#components/shortcut'
import { ago, awaitingTitle, examine, type AwaitingGate } from '#lib/gates'

/** The oldest decision awaiting the user, in one band. */
export function DecisionBand({ gate }: { gate: AwaitingGate }) {
  const navigate = useNavigate()
  useEnter(() => void navigate(examine(gate)))
  const missing = gate.criteria.total - gate.criteria.done

  return (
    <Card
      id="a-decider"
      role="region"
      aria-label="À décider maintenant"
      className="flex-row flex-wrap items-center gap-x-6 gap-y-3 bg-secondary px-[18px] py-4"
    >
      <div className="min-w-0 flex-[1_1_320px]">
        <p className="num truncate text-xs text-muted-foreground">
          <span className="font-medium text-info">À décider · </span>
          {gate.projectName}
          {gate.requesterName ? ` · ${gate.requesterName}, ${ago(gate.createdAt)}` : ''}
        </p>
        <h2 className="mt-1 line-clamp-2 text-lg leading-6 font-semibold tracking-[-0.02em]">
          {awaitingTitle(gate)}
        </h2>
      </div>
      {gate.kind === 'phase' && gate.criteria.total > 0 ? (
        <span
          className={`num text-[13px] whitespace-nowrap ${missing > 0 ? 'text-warning-soft' : 'text-success-soft'}`}
        >
          {missing > 0
            ? `${missing} critère${missing > 1 ? 's' : ''} manquant${missing > 1 ? 's' : ''}`
            : 'Tous les critères remplis'}
        </span>
      ) : null}
      <Link {...examine(gate)} aria-keyshortcuts="Enter" className={buttonVariants()}>
        Examiner la demande <Shortcut keys={['Enter']} />
      </Link>
    </Card>
  )
}
