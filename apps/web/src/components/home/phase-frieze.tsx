import { cn } from '@repo/ui/lib/utils'
import type { HomeProject } from '#lib/home'

/** A project's phases as segments: done, open (in blue, red if at risk), to come. */
export function PhaseFrieze({
  phases,
  atRisk,
  names,
  className,
}: {
  phases: HomeProject['phases']
  atRisk?: boolean
  /** Writes the name of each phase under it. */
  names?: boolean
  className?: string
}) {
  if (phases.length === 0) return null
  const done = phases.filter((phase) => phase.status === 'done').length
  return (
    <span
      role="img"
      aria-label={`${done} étape${done > 1 ? 's' : ''} sur ${phases.length} franchie${done > 1 ? 's' : ''}`}
      className={cn('flex gap-1', className)}
    >
      {phases.map((phase) => {
        const open = phase.status !== 'done' && phase.status !== 'upcoming'
        return (
          <span key={phase.id} className="min-w-0 flex-1">
            <span
              className={cn(
                'block h-1.5 rounded-full',
                phase.status === 'done'
                  ? 'bg-success'
                  : open
                    ? atRisk
                      ? 'bg-destructive'
                      : 'bg-info'
                    : 'bg-foreground/10',
              )}
            />
            {names ? (
              <span
                className={cn(
                  'mt-1.5 block truncate text-xs',
                  open ? 'font-semibold' : 'text-muted-foreground',
                )}
              >
                {phase.name}
              </span>
            ) : null}
          </span>
        )
      })}
    </span>
  )
}
