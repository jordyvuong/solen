import type { TaskStatus } from '@repo/core'
import { cn } from '@repo/ui/lib/utils'

/** Each column's mark (Tâches mockup): dotted, a quarter, three quarters, done. */
export function StatusMark({ status, className }: { status: TaskStatus; className?: string }) {
  const ring = { cx: 12, cy: 12, r: 9, fill: 'none', strokeWidth: 2.5 }
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn('size-3.5 flex-none', className)}>
      {status === 'todo' ? (
        <circle {...ring} className="stroke-subtle" strokeDasharray="3.5 3" />
      ) : status === 'done' ? (
        <>
          <circle cx="12" cy="12" r="10.5" className="fill-success" />
          <path
            d="m7.5 12.2 3 3 6-6"
            fill="none"
            className="stroke-background"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      ) : (
        <>
          <circle {...ring} className="stroke-foreground/12" />
          <path
            d={status === 'in_progress' ? 'M12 3a9 9 0 0 1 9 9' : 'M12 3a9 9 0 1 1-9 9'}
            fill="none"
            strokeWidth="2.5"
            strokeLinecap="round"
            className={status === 'in_progress' ? 'stroke-info' : 'stroke-warning'}
          />
        </>
      )}
    </svg>
  )
}
