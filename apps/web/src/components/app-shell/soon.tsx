import { cn } from '@repo/ui/lib/utils'
import type { ComponentType, SVGProps } from 'react'

export type IconComponent = ComponentType<SVGProps<SVGSVGElement>>

/**
 * Entries of the target interface whose feature is not built yet: shown dimmed,
 * not focusable as links, and labelled "Bientôt" for screen readers too.
 */
export function SoonTag({ className }: { className?: string }) {
  return (
    <span className={cn('ml-auto text-[11px] font-medium text-subtle', className)}>Bientôt</span>
  )
}
