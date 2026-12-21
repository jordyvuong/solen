import { MEETING_CADENCES, nextOccurrence, type MeetingCadence } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Check, ListPlus } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Shortcut } from '#components/shortcut'
import { useKeyShortcut } from '#lib/key-shortcut'
import { errorMessage } from '#lib/messages'
import {
  CADENCE_LABEL,
  meetingRequests,
  meetingsKey,
  shortWhen,
  type MeetingDetail,
} from '#lib/meetings'

/**
 * "Préparer la suivante" (S): the next meeting of a point that comes back. Choosing a
 * rhythm makes it (and the series, the first time); once it exists, the button opens it.
 */
export function NextMeeting({
  projectId,
  detail,
  onOpen,
  variant = 'default',
}: {
  projectId: string
  detail: MeetingDetail
  onOpen: (meetingId: string) => void
  variant?: 'default' | 'outline'
}) {
  const { meeting, series, next, canPlan } = detail
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const prepare = useMutation({
    mutationFn: (cadence: MeetingCadence) => {
      const startsAt = new Date(meeting.startsAt)
      const start = nextOccurrence(startsAt, cadence, new Date())
      const end = new Date(
        start.getTime() + (new Date(meeting.endsAt).getTime() - startsAt.getTime()),
      )
      return meetingRequests(projectId, meeting.id).prepareNext({
        startsAt: start.toISOString(),
        endsAt: end.toISOString(),
        cadence,
      })
    },
    onSuccess: ({ id }) => {
      void queryClient.invalidateQueries({ queryKey: meetingsKey(projectId) })
      onOpen(id)
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
  useKeyShortcut('s', () => (next ? onOpen(next.id) : setOpen(true)), canPlan || Boolean(next))

  if (next) {
    return (
      <Button size="sm" variant={variant} aria-keyshortcuts="S" onClick={() => onOpen(next.id)}>
        <span className="max-sm:sr-only">Réunion suivante</span>
        <ArrowRight aria-hidden />
      </Button>
    )
  }
  if (!canPlan) return null
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        render={
          <Button
            size="sm"
            variant={variant}
            aria-keyshortcuts="S"
            aria-label="Préparer la réunion suivante"
            disabled={prepare.isPending}
          />
        }
      >
        <ListPlus aria-hidden />
        <span className="max-sm:sr-only">Préparer la suivante</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center justify-between">
            Elle reviendra…
            <Shortcut keys={['S']} />
          </DropdownMenuLabel>
          {MEETING_CADENCES.map((cadence) => (
            <DropdownMenuItem key={cadence} onClick={() => prepare.mutate(cadence)}>
              <span className="flex-1">{CADENCE_LABEL[cadence]}</span>
              <span className="num text-xs text-muted-foreground">
                {shortWhen(nextOccurrence(new Date(meeting.startsAt), cadence, new Date()))}
              </span>
              {series?.cadence === cadence ? <Check aria-hidden /> : null}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
