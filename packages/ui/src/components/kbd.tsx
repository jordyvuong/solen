import type { ComponentProps } from 'react'
import { cn } from '#lib/utils'

// DESIGN.md: keyboard shortcut, thin border, 11 px.
export function Kbd({ className, ...props }: ComponentProps<'kbd'>) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-sm border px-1 font-sans text-[11px] font-medium text-muted-foreground',
        '[[data-slot=button]_&]:border-current/20 [[data-slot=button]_&]:text-current/70',
        className,
      )}
      {...props}
    />
  )
}
