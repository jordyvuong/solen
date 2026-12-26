import { CalendarDays } from 'lucide-react'
import { useId, useState } from 'react'
import { fr } from 'react-day-picker/locale'
import { cn } from '#lib/utils'
import { Button } from './button'
import { Calendar } from './calendar'
import { Field, FieldDescription, FieldError, FieldLabel } from './field'
import { Popover, PopoverContent, PopoverTrigger } from './popover'

// Calendar days ("YYYY-MM-DD") are handled at noon UTC: no time zone moves them.
const toDate = (iso: string) => new Date(`${iso}T12:00:00Z`)
const toIso = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

const longFormat = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

/** A long date: "Lun. 6 janv. 2027". */
export function formatLongDay(iso: string) {
  const text = longFormat.format(toDate(iso))
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** The month grid alone, for a popover that offers more than a date. */
export function DayCalendar({
  value,
  onChange,
}: {
  /** "YYYY-MM-DD", or empty. */
  value: string
  onChange: (value: string) => void
}) {
  const selected = value ? toDate(value) : undefined
  return (
    <Calendar
      mode="single"
      locale={fr}
      weekStartsOn={1}
      selected={selected}
      defaultMonth={selected}
      onSelect={(date) => onChange(date ? toIso(date) : '')}
    />
  )
}

interface DateFieldProps {
  label: string
  /** "YYYY-MM-DD", or empty. */
  value: string
  onChange: (value: string) => void
  placeholder?: string
  hint?: string
  error?: string
  /** Days before this one ("YYYY-MM-DD") cannot be picked. */
  min?: string
  /** Hides the label from sight (it stays for screen readers). */
  hideLabel?: boolean
  className?: string
}

/**
 * A day picked in a calendar (shadcn Calendar in a Popover), shown in full in
 * French. Weeks start on Monday.
 */
export function DateField({
  label,
  value,
  onChange,
  placeholder = 'Choisir une date',
  hint,
  error,
  min,
  hideLabel,
  className,
}: DateFieldProps) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const selected = value ? toDate(value) : undefined
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined

  return (
    <Field data-invalid={error ? true : undefined} className={className}>
      <FieldLabel htmlFor={id} className={cn(hideLabel && 'sr-only')}>
        {label}
      </FieldLabel>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              id={id}
              variant="outline"
              aria-invalid={error ? true : undefined}
              aria-describedby={describedBy}
              className={cn(
                'num w-full justify-start gap-2.5 font-normal',
                !value && 'text-muted-foreground',
              )}
            />
          }
        >
          <CalendarDays aria-hidden className="text-muted-foreground" />
          {value ? formatLongDay(value) : placeholder}
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-0">
          <Calendar
            mode="single"
            locale={fr}
            weekStartsOn={1}
            selected={selected}
            defaultMonth={selected ?? (min ? toDate(min) : undefined)}
            disabled={min ? { before: toDate(min) } : undefined}
            onSelect={(date) => {
              onChange(date ? toIso(date) : '')
              setOpen(false)
            }}
          />
        </PopoverContent>
      </Popover>
      {error ? (
        <FieldError id={`${id}-error`}>{error}</FieldError>
      ) : hint ? (
        <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>
      ) : null}
    </Field>
  )
}
