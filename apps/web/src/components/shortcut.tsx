import { Kbd, KbdGroup } from '@repo/ui/components/kbd'
import { cn } from '@repo/ui/lib/utils'
import { SYMBOLS, type ShortcutKey } from '#lib/shortcuts'

/**
 * A shortcut shown in its button, right of the label (DESIGN.md, Comportements):
 * the system's symbols, no words around, at 55 % of the button's color, hidden
 * from screen readers (the button carries `aria-keyshortcuts`). In a tooltip, the
 * same keys follow the tooltip's colors.
 */
export function Shortcut({
  keys,
  className,
}: {
  keys: readonly ShortcutKey[]
  className?: string
}) {
  return (
    <KbdGroup aria-hidden className={cn('ml-0.5 opacity-55', className)}>
      {keys.map((key) => (
        <Kbd key={key} className="h-auto min-w-0 bg-transparent px-0 text-[11px] text-current">
          {SYMBOLS[key] ?? key.toUpperCase()}
        </Kbd>
      ))}
    </KbdGroup>
  )
}
