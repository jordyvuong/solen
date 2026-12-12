import { MEETING_LOCATION_MAX, MEETING_MINUTES, MEETING_TITLE_MAX, meetingEnd } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import { DateField } from '@repo/ui/components/date-field'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { TextField } from '@repo/ui/components/text-field'
import { TimeField } from '@repo/ui/components/time-field'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Shortcut } from '#components/shortcut'
import {
  createMeeting,
  instantOf,
  meetingRequests,
  meetingsKey,
  type MeetingDetail,
} from '#lib/meetings'
import { errorMessage } from '#lib/messages'

const pad = (n: number) => String(n).padStart(2, '0')
const dayIso = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
const timeIso = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`

/** "08:00" gives "08:30": the end of a meeting that starts then (not past midnight). */
function endAfter(time: string) {
  const [hours = 0, minutes = 0] = time.split(':').map(Number)
  const end = Math.min(hours * 60 + minutes + MEETING_MINUTES, 23 * 60 + 59)
  return `${pad(Math.floor(end / 60))}:${pad(end % 60)}`
}

/** The next full hour, for a meeting being planned. */
function nextHour() {
  const date = new Date()
  date.setMinutes(0, 0, 0)
  date.setHours(date.getHours() + 1)
  return date
}

/**
 * Plans a meeting, or changes the one given (title, day, hours, place). Creating opens
 * the new meeting.
 */
export function MeetingDialog({
  projectId,
  meeting,
  open,
  onOpenChange,
  onCreated,
}: {
  projectId: string
  meeting?: MeetingDetail['meeting']
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated?: (id: string) => void
}) {
  // A dialog opened again starts from what it is given, not from what was left in it.
  return open ? (
    <Form
      key={meeting?.id ?? 'new'}
      projectId={projectId}
      meeting={meeting}
      onOpenChange={onOpenChange}
      onCreated={onCreated}
    />
  ) : null
}

function Form({
  projectId,
  meeting,
  onOpenChange,
  onCreated,
}: {
  projectId: string
  meeting?: MeetingDetail['meeting']
  onOpenChange: (open: boolean) => void
  onCreated?: (id: string) => void
}) {
  const queryClient = useQueryClient()
  const start = meeting ? new Date(meeting.startsAt) : nextHour()
  const end = meeting ? new Date(meeting.endsAt) : meetingEnd(start, null)
  const [title, setTitle] = useState(meeting?.title ?? '')
  const [day, setDay] = useState(dayIso(start))
  const [from, setFrom] = useState(timeIso(start))
  const [to, setTo] = useState(timeIso(end))
  const [location, setLocation] = useState(meeting?.location ?? '')

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        title: title.trim(),
        startsAt: instantOf(day, from),
        endsAt: instantOf(day, to),
        location: location.trim() || null,
      }
      if (meeting) {
        await meetingRequests(projectId, meeting.id).update(body)
        return meeting.id
      }
      return (await createMeeting(projectId, body)).id
    },
    onSuccess: (id) => {
      void queryClient.invalidateQueries({ queryKey: meetingsKey(projectId) })
      onOpenChange(false)
      if (!meeting) onCreated?.(id)
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  const ready = title.trim().length > 0 && day !== ''
  function submit(event: FormEvent) {
    event.preventDefault()
    if (ready && !save.isPending) save.mutate()
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{meeting ? 'Modifier la réunion' : 'Nouvelle réunion'}</DialogTitle>
            <DialogDescription>
              {meeting
                ? 'Le titre, le moment et le lieu.'
                : 'Vous préparerez l’ordre du jour ensuite, avec les participants.'}
            </DialogDescription>
          </DialogHeader>
          <TextField
            label="Titre"
            value={title}
            maxLength={MEETING_TITLE_MAX}
            placeholder="Point hebdo"
            autoFocus
            onChange={(event) => setTitle(event.target.value)}
          />
          <DateField label="Jour" value={day} onChange={setDay} />
          <div className="grid grid-cols-2 gap-3">
            <TimeField
              label="Début"
              value={from}
              onChange={(value) => {
                setFrom(value)
                setTo(endAfter(value))
              }}
            />
            <TimeField label="Fin" value={to} from={from} onChange={setTo} />
          </div>
          <TextField
            label="Lieu ou lien"
            value={location}
            maxLength={MEETING_LOCATION_MAX}
            placeholder="Salle, visio…"
            onChange={(event) => setLocation(event.target.value)}
          />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Annuler
            </Button>
            <Button type="submit" disabled={!ready || save.isPending}>
              {meeting ? 'Enregistrer' : 'Planifier'}
              <Shortcut keys={['Enter']} />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
