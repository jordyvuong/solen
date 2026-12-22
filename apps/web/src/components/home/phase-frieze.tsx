import { cn } from '@repo/ui/lib/utils'
import type { HomeProject } from '#lib/home'

/** A project's phases as segments: done, open (in blue, red if at risk), to come. */
export function PhaseFrieze({
  phases,
  atRisk,
  className,
}: {
  phases: HomeProject['phases']
  atRisk?: boolean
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
          <span
            key={phase.id}
            className={cn(
              'h-1.5 min-w-0 flex-1 rounded-full',
              phase.status === 'done'
                ? 'bg-success'
                : open
                  ? atRisk
                    ? 'bg-destructive'
                    : 'bg-info'
                  : 'bg-foreground/10',
            )}
          />
        )
      })}
    </span>
  )
}
