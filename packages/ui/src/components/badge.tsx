import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '#lib/utils'

// DESIGN.md: status pill = colored dot + label, 14 % tinted background, light-tint text.
// Color never carries the information alone: always pass a label.
const badgeVariants = cva(
  'inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap',
  {
    variants: {
      tone: {
        neutral: 'bg-secondary text-foreground-2',
        info: 'bg-info/14 text-info-soft',
        success: 'bg-success/14 text-success-soft',
        warning: 'bg-warning/14 text-warning-soft',
        destructive: 'bg-destructive/14 text-destructive-soft',
      },
    },
    defaultVariants: { tone: 'neutral' },
  },
)

export function Badge({
  className,
  tone,
  dot = true,
  children,
  ...props
}: ComponentProps<'span'> & VariantProps<typeof badgeVariants> & { dot?: boolean }) {
  return (
    <span data-slot="badge" className={cn(badgeVariants({ tone }), className)} {...props}>
      {dot && <span aria-hidden className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  )
}

export { badgeVariants }
