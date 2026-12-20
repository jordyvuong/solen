import { cn } from '@repo/ui/lib/utils'

/** A filter chip of the mockups. */
export const chipClass = (active: boolean) =>
  cn(
    'inline-flex h-7 items-center gap-[7px] rounded-lg border bg-card px-2.5 text-xs whitespace-nowrap text-foreground-2 outline-none hover:border-input focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 aria-pressed:border-info/60 aria-pressed:text-foreground',
    active && 'text-foreground',
  )
