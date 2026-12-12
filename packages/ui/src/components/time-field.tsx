import { Clock } from 'lucide-react'
import { useId } from 'react'
import { Field, FieldLabel } from './field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select'

const STEP = 15

const toMinutes = (time: string) => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number)
  return hours * 60 + minutes
}
const toTime = (total: number) =>
  `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`

/** "45 min", "1 h", "1 h 30". */
function duration(minutes: number) {
  if (minutes < 60) return `${minutes} min`
  const rest = minutes % 60
  return rest ? `${Math.floor(minutes / 60)} h ${rest}` : `${minutes / 60} h`
}

/** Puts the chosen time in the middle of the list, the times around it in sight. */
function center(item: HTMLElement | null) {
  // After the list has placed itself and scrolled the item just into view.
  if (item) requestAnimationFrame(() => item.scrollIntoView({ block: 'center' }))
}

interface TimeFieldProps {
  label: string
  /** "HH:MM". */
  value: string
  onChange: (value: string) => void
  /** A start time: only later times are offered, each with the duration it makes. */
  from?: string
  className?: string
}

/**
 * A time picked in a list, every quarter of an hour (shadcn has no time picker: this is
 * its Select). The list opens on the chosen time; typing digits jumps to one.
 */
export function TimeField({ label, value, onChange, from, className }: TimeFieldProps) {
  const id = useId()
  const first = from ? toMinutes(from) + STEP : 0
  const times = new Set<number>()
  for (let time = first; time < 24 * 60; time += STEP) times.add(time)
  // A time set elsewhere (10:07) stays in its place in the list.
  if (value && toMinutes(value) >= first) times.add(toMinutes(value))

  return (
    <Field className={className}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select value={value} onValueChange={(next) => next && onChange(next)}>
        <SelectTrigger id={id} className="num w-full">
          <Clock aria-hidden className="text-muted-foreground" />
          <span className="flex-1 text-left">
            <SelectValue />
          </span>
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false} className="num max-h-60">
          {[...times]
            .sort((a, b) => a - b)
            .map((time) => (
              <SelectItem
                key={time}
                value={toTime(time)}
                ref={toTime(time) === value ? center : undefined}
              >
                {toTime(time)}
                {from ? (
                  <span className="text-muted-foreground">{duration(time - toMinutes(from))}</span>
                ) : null}
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
    </Field>
  )
}
