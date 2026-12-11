import { cn } from '@repo/ui/lib/utils'
import type { ReactNode } from 'react'

/**
 * One switch between a few views (Plan / Commentaires, Liste / Tableau…): a
 * single frame, the chosen option filled, nothing drawn around it. `tabs`
 * when it swaps a panel, `group` when it only changes what a page shows.
 */
export function Segmented({
  label,
  kind = 'group',
  size = 'md',
  className,
  children,
}: {
  label: string
  kind?: 'tabs' | 'group'
  /** `sm` beside a heading: the switch never looks bigger than the title it sits next to. */
  size?: 'md' | 'sm'
  className?: string
  children: ReactNode
}) {
  return (
    <div
      role={kind === 'tabs' ? 'tablist' : 'group'}
      aria-label={label}
      className={cn(
        'flex rounded-lg border p-0.5',
        size === 'sm' ? 'text-xs [&_button]:px-2 [&_button]:py-0.5' : 'text-[13px]',
        className,
      )}
    >
      {children}
    </div>
  )
}

export const segmentedItem =
  'flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50'
const segmentedChosen = 'bg-accent font-medium text-foreground'

export function SegmentedItem({
  chosen,
  kind = 'group',
  onClick,
  className,
  children,
}: {
  chosen: boolean
  kind?: 'tabs' | 'group'
  onClick: () => void
  className?: string
  children: ReactNode
}) {
  return (
    <button
      type="button"
      role={kind === 'tabs' ? 'tab' : undefined}
      aria-selected={kind === 'tabs' ? chosen : undefined}
      aria-pressed={kind === 'group' ? chosen : undefined}
      onClick={onClick}
      className={cn(segmentedItem, chosen && segmentedChosen, className)}
    >
      {children}
    </button>
  )
}
