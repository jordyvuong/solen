import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { chipClass } from '#lib/chip'

/** A filter chip, opening the list of its values. */
export function FilterMenu({
  label,
  value,
  items,
  active,
  disabled,
  open,
  onOpenChange,
  onValueChange,
}: {
  label: ReactNode
  value: string
  items: { value: string; label: string }[]
  active: boolean
  disabled?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onValueChange: (value: string) => void
}) {
  const [first, ...rest] = items
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger disabled={disabled} className={chipClass(active)}>
        {label}
        <ChevronDown aria-hidden className="size-3" strokeWidth={2.5} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => typeof next === 'string' && onValueChange(next)}
        >
          {first ? (
            <DropdownMenuRadioItem value={first.value}>{first.label}</DropdownMenuRadioItem>
          ) : null}
          {rest.length > 0 ? <DropdownMenuSeparator /> : null}
          {rest.map((item) => (
            <DropdownMenuRadioItem key={item.value} value={item.value}>
              {item.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
