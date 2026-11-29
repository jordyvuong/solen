import { Autocomplete } from '@base-ui/react/autocomplete'
import { useId, useState } from 'react'
import { Field, FieldDescription, FieldLabel } from './field'
import { Input } from './input'

interface SuggestFieldProps {
  label: string
  value: string
  onChange: (value: string) => void
  /** Offered as you type; any other text is accepted too. */
  suggestions: string[]
  placeholder?: string
  hint?: string
  maxLength?: number
}

/**
 * A text input with suggestions (Base UI Autocomplete): pick one, or type
 * something new. shadcn has no autocomplete: the input is shadcn's Input and the
 * list takes the classes of shadcn's ComboboxContent and ComboboxItem.
 */
export function SuggestField({
  label,
  value,
  onChange,
  suggestions,
  placeholder,
  hint,
  maxLength,
}: SuggestFieldProps) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const { contains } = Autocomplete.useFilter({ sensitivity: 'base' })
  // Closed when nothing matches: an open, empty list would still hide the page from screen readers.
  const matching = suggestions.some((item) => contains(item, value) && item !== value)
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Autocomplete.Root
        items={suggestions}
        value={value}
        onValueChange={onChange}
        open={open && matching}
        onOpenChange={setOpen}
        openOnInputClick
      >
        <Autocomplete.Input
          id={id}
          placeholder={placeholder}
          maxLength={maxLength}
          aria-describedby={hint ? `${id}-hint` : undefined}
          render={<Input />}
        />
        <Autocomplete.Portal>
          <Autocomplete.Positioner sideOffset={6} align="start" className="isolate z-50">
            <Autocomplete.Popup className="max-h-(--available-height) w-(--anchor-width) max-w-(--available-width) origin-(--transform-origin) overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=top]:slide-in-from-bottom-2 data-empty:hidden">
              <Autocomplete.List className="max-h-72 scroll-py-1 overflow-y-auto overscroll-contain p-1 data-empty:p-0">
                {(item: string) => (
                  <Autocomplete.Item
                    key={item}
                    value={item}
                    className="relative flex w-full cursor-default items-center gap-2 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                  >
                    {item}
                  </Autocomplete.Item>
                )}
              </Autocomplete.List>
            </Autocomplete.Popup>
          </Autocomplete.Positioner>
        </Autocomplete.Portal>
      </Autocomplete.Root>
      {hint ? <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription> : null}
    </Field>
  )
}
