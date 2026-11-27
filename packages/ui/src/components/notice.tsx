import type { ReactNode } from 'react'
import { cn } from '#lib/utils'

/**
 * Light warning banner placed under a card, never inside it: icon, one
 * sentence, and the action that resolves it.
 */
export function Notice({
  children,
  action,
  className,
}: {
  children: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div
      data-slot="notice"
      role="note"
      className={cn(
        'flex flex-wrap items-center gap-3 rounded-[10px] border border-warning/25 bg-warning/8 px-3.5 py-3',
        className,
      )}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4 shrink-0 fill-warning">
        <path
          fillRule="evenodd"
          d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm-1 5v7h2V7zm0 9v2h2v-2z"
        />
      </svg>
      <p className="min-w-48 flex-1 text-[13px] text-foreground-2">{children}</p>
      {action}
    </div>
  )
}
