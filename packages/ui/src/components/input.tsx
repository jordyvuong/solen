import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '#lib/utils'

// DESIGN.md: control border, no shadow, 3 px accent ring on focus.
// `lg` (42 px, 10 px radius) is for the signed-out screens, as in the sign-in mockup.
const inputVariants = cva(
  [
    'w-full min-w-0 border border-input bg-background text-sm transition-[color,box-shadow] outline-none selection:bg-info/30 placeholder:text-subtle disabled:pointer-events-none disabled:opacity-50 read-only:text-muted-foreground',
    'focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/18 focus-visible:outline-none',
    'aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive/18',
  ],
  {
    variants: {
      size: {
        default: 'h-9 rounded-md px-3',
        lg: 'h-[42px] rounded-[10px] px-3',
      },
    },
    defaultVariants: { size: 'default' },
  },
)

export type InputProps = Omit<ComponentProps<'input'>, 'size'> & VariantProps<typeof inputVariants>

export function Input({ className, size, ...props }: InputProps) {
  return <input data-slot="input" className={cn(inputVariants({ size }), className)} {...props} />
}
