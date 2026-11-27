import type { ComponentProps, ReactNode } from 'react'
import { cn } from '#lib/utils'

/**
 * Empty list or section (DESIGN.md: an empty state says what to do and offers
 * the action in one click). Centered icon, title, one sentence, optional action.
 */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
  ...props
}: Omit<ComponentProps<'div'>, 'title'> & {
  icon?: ReactNode
  title: string
  description?: ReactNode
  action?: ReactNode
}) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        'flex flex-col items-center gap-1.5 px-5 py-6 text-center [&_svg]:size-5 [&_svg]:text-muted-foreground',
        className,
      )}
      {...props}
    >
      {icon ? <div className="mb-1">{icon}</div> : null}
      <p className="text-[13px] font-medium">{title}</p>
      {description ? <p className="text-[13px] text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  )
}
