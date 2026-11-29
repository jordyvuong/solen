import { Button } from '@repo/ui/components/button'
import { Field, FieldLabel } from '@repo/ui/components/field'
import { Input } from '@repo/ui/components/input'
import { Popover, PopoverContent, PopoverTrigger } from '@repo/ui/components/popover'
import { useId, useState } from 'react'

/**
 * "Lever ce critère": the one who decides waives it, with a reason (journalised):
 * an approver during a review, or the manager who validates the phase directly.
 */
export function WaivePopover({
  label,
  onWaive,
}: {
  label: string
  onWaive: (reason: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const id = useId()
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="outline" size="sm" aria-label={`Lever le critère ${label}`} />}
      >
        Lever
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <form
          className="grid gap-2.5"
          onSubmit={(event) => {
            event.preventDefault()
            if (!reason.trim()) return
            onWaive(reason.trim())
            setOpen(false)
          }}
        >
          <Field>
            <FieldLabel htmlFor={id}>Pourquoi le lever ?</FieldLabel>
            <Input
              id={id}
              autoFocus
              required
              maxLength={2000}
              placeholder="Validé en réunion, sans objet…"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          <Button type="submit" size="sm" disabled={!reason.trim()} className="justify-self-end">
            Lever le critère
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}
