import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '#lib/utils'

// shadcn Alert, adapted to DESIGN.md: 14 % tinted background, light-tint text, 10 px radius.
const alertVariants = cva(
  'relative grid w-full grid-cols-[0_1fr] items-start gap-y-0.5 rounded-[10px] border px-3 py-2.5 text-[13px] has-[>svg]:grid-cols-[calc(var(--spacing)*4)_1fr] has-[>svg]:gap-x-2.5 [&>svg]:size-4 [&>svg]:translate-y-px [&>svg]:text-current',
  {
    variants: {
      variant: {
        default: 'bg-background text-muted-foreground',
        destructive: 'border-destructive/30 bg-destructive/14 text-destructive-soft',
        success: 'border-success/30 bg-success/14 text-success-soft',
      },
    },
    defaultVariants: { variant: 'default' },
  },
)

/**
 * Errors are announced at once (`role="alert"`), confirmations politely
 * (`role="status"`); neutral notes are not announced.
 */
export function Alert({
  className,
  variant,
  role,
  ...props
}: ComponentProps<'div'> & VariantProps<typeof alertVariants>) {
  const defaultRole =
    variant === 'destructive' ? 'alert' : variant === 'success' ? 'status' : undefined
  return (
    <div
      data-slot="alert"
      role={role ?? defaultRole}
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  )
}

export function AlertTitle({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-title"
      className={cn('col-start-2 font-medium tracking-tight', className)}
      {...props}
    />
  )
}

export function AlertDescription({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-description"
      className={cn('col-start-2 grid justify-items-start gap-1 [&_p]:leading-relaxed', className)}
      {...props}
    />
  )
}
