import { localDay, postponeDates } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import { DayCalendar } from '@repo/ui/components/date-field'
import { Popover, PopoverContent, PopoverTrigger } from '@repo/ui/components/popover'
import { cn } from '@repo/ui/lib/utils'
import { CalendarDays } from 'lucide-react'
import { useState } from 'react'
import { dueLabel, useReschedule, type AssignedTask } from '#lib/tasks'

const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric' })

/** A task's due date in a list: a button that puts it off without opening the task. */
export function DueMenu({ task }: { task: AssignedTask }) {
  const [open, setOpen] = useState(false)
  const reschedule = useReschedule()
  const due = task.dueDate ? dueLabel(task.dueDate, task.status) : null
  const dates = postponeDates(localDay(new Date()))

  function pick(date: string | null) {
    setOpen(false)
    if (date !== task.dueDate) reschedule(task, date)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      {/* A fixed column keeps the rows aligned; the button is only as wide as its date. */}
      <span className="flex w-[112px] flex-none justify-end">
        <PopoverTrigger
          aria-label={`Échéance de ${task.title} : ${due?.text ?? 'aucune'}`}
          className={cn(
            'num relative z-10 flex h-7 items-center gap-1.5 rounded-lg border bg-card px-2 text-xs whitespace-nowrap outline-none hover:border-input hover:bg-foreground/6 focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-expanded:border-input aria-expanded:bg-foreground/6',
            due?.late
              ? 'text-destructive-soft'
              : due
                ? 'text-foreground-2'
                : 'text-muted-foreground',
          )}
        >
          <CalendarDays aria-hidden className="size-3.5 flex-none" />
          {due?.text ?? 'Planifier'}
        </PopoverTrigger>
      </span>
      {/* Focus goes back to the button for the keyboard only: a click leaves no ring behind. */}
      <PopoverContent
        align="end"
        finalFocus={(closedBy) => closedBy === 'keyboard'}
        className="w-60 gap-0 p-1.5"
      >
        {[
          ['Aujourd’hui', dates.today],
          ['Demain', dates.tomorrow],
          ['Lundi prochain', dates.nextMonday],
        ].map(([label, date]) => (
          <Button
            key={label}
            variant="ghost"
            className="justify-between font-normal"
            onClick={() => pick(date!)}
          >
            {label}
            <span aria-hidden className="num text-xs text-muted-foreground">
              {weekday.format(new Date(`${date}T12:00:00`))}
            </span>
          </Button>
        ))}
        <div className="mt-1 flex justify-center border-t pt-1">
          <DayCalendar value={task.dueDate ?? ''} onChange={(date) => pick(date || null)} />
        </div>
        {task.dueDate ? (
          <Button
            variant="ghost"
            className="justify-start border-t font-normal text-muted-foreground"
            onClick={() => pick(null)}
          >
            Retirer l’échéance
          </Button>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
