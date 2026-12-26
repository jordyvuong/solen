import { localDay, postponeDates } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import { DateField } from '@repo/ui/components/date-field'
import { Popover, PopoverContent, PopoverTrigger } from '@repo/ui/components/popover'
import { cn } from '@repo/ui/lib/utils'
import { CalendarDays } from 'lucide-react'
import { useState } from 'react'
import { dueLabel, useReschedule, type AssignedTask } from '#lib/tasks'

/** A task's due date in a list, clicked to put it off without opening the task. */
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
      <PopoverTrigger
        aria-label={`Échéance de ${task.title} : ${due?.text ?? 'aucune'}`}
        className={cn(
          'num relative z-10 flex h-7 w-[86px] flex-none items-center justify-end rounded-md px-1.5 text-[13px] outline-none hover:bg-foreground/6 focus-visible:ring-[3px] focus-visible:ring-ring/50',
          due?.late ? 'text-destructive-soft' : 'text-muted-foreground',
        )}
      >
        {due ? due.text : <CalendarDays aria-hidden className="size-4 text-subtle" />}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-56 gap-1">
        {[
          ['Aujourd’hui', dates.today],
          ['Demain', dates.tomorrow],
          ['Lundi prochain', dates.nextMonday],
        ].map(([label, date]) => (
          <Button key={label} variant="ghost" className="justify-start" onClick={() => pick(date!)}>
            {label}
          </Button>
        ))}
        <DateField
          label="Autre date"
          hideLabel
          value={task.dueDate ?? ''}
          onChange={(date) => pick(date || null)}
        />
        {task.dueDate ? (
          <Button variant="ghost" className="justify-start" onClick={() => pick(null)}>
            Retirer l’échéance
          </Button>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
