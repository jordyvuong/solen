import { elapsedMinutes } from '@repo/core'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@repo/ui/components/alert-dialog'
import { Button } from '@repo/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@repo/ui/components/popover'
import { cn } from '@repo/ui/lib/utils'
import { useQuery } from '@tanstack/react-query'
import { MapPin, MoreHorizontal, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { DocumentEditor } from '#components/document-editor'
import { MeetingDialog } from '#components/meeting-dialog'
import { Actions, Agenda, Decisions } from '#components/meeting-sections'
import { UserAvatar } from '#components/user-avatar'
import { useLiveDocument } from '#lib/live-document'
import {
  meetingQuery,
  meetingRequests,
  momentOf,
  useMeetingChange,
  whenLabel,
  type Attendee,
  type MeetingDetail,
} from '#lib/meetings'
import { STATE_LABEL } from '#lib/documents'
import { errorMessage } from '#lib/messages'

const STATUS_LABEL = {
  invited: 'Invité',
  present: 'Présent',
  excused: 'Excusé',
} as const

/** A meeting open: its bar, participants, agenda, notes, decisions and actions. */
export function MeetingView({
  projectId,
  meetingId,
  onDeleted,
}: {
  projectId: string
  meetingId: string
  onDeleted: () => void
}) {
  const { data: detail, error } = useQuery(meetingQuery(projectId, meetingId))
  if (error && !detail) {
    return <p className="p-8 text-sm text-muted-foreground">{errorMessage(error)}</p>
  }
  if (!detail) return <div className="flex-1" aria-busy />
  return <Loaded projectId={projectId} detail={detail} onDeleted={onDeleted} />
}

function Loaded({
  projectId,
  detail,
  onDeleted,
}: {
  projectId: string
  detail: MeetingDetail
  onDeleted: () => void
}) {
  const { meeting, canEdit } = detail
  const requests = meetingRequests(projectId, meeting.id)
  const { live, synced, state } = useLiveDocument(meeting.documentId)
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const move = useMeetingChange(projectId, meeting.id, requests.status, (d, status) => ({
    ...d,
    meeting: {
      ...d.meeting,
      status,
      finishedAt: status === 'done' ? new Date().toISOString() : null,
    },
  }))
  const rename = useMeetingChange(
    projectId,
    meeting.id,
    (title: string) => requests.update({ title }),
    (d, title) => ({ ...d, meeting: { ...d.meeting, title } }),
  )
  const remove = useMeetingChange(projectId, meeting.id, requests.remove)

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex h-[52px] flex-none items-center gap-2.5 border-b px-4 sm:px-6">
        <StatusPill detail={detail} />
        <span className="flex-1" />
        {canEdit ? (
          <>
            {meeting.status === 'done' ? (
              <Button size="sm" variant="outline" onClick={() => move.mutate('planned')}>
                Rouvrir
              </Button>
            ) : momentOf(meeting, new Date()) !== 'upcoming' ? (
              <Button size="sm" onClick={() => move.mutate('done')}>
                Terminer la réunion
              </Button>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button variant="ghost" size="icon-sm" aria-label="Plus d’actions" />}
              >
                <MoreHorizontal aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setEditing(true)}>
                  Modifier la réunion
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => setDeleting(true)}>
                  Supprimer la réunion
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        ) : null}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <article className="mx-auto flex max-w-[760px] flex-col gap-7 px-5 py-7 sm:px-10 sm:pb-16">
          <div>
            <TitleField
              key={meeting.title}
              value={meeting.title}
              disabled={!canEdit}
              onSave={(title) => rename.mutate(title)}
            />
            <p className="num mt-2 flex flex-wrap items-center gap-x-3 text-[13px] text-muted-foreground">
              {whenLabel(meeting.startsAt, meeting.endsAt)}
              {meeting.location ? (
                <span className="flex items-center gap-1">
                  <MapPin aria-hidden className="size-3.5" />
                  {meeting.location}
                </span>
              ) : null}
            </p>
            <Attendees projectId={projectId} detail={detail} />
          </div>

          <Agenda projectId={projectId} detail={detail} />

          <section aria-labelledby="meeting-notes" className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="meeting-notes" className="text-base font-semibold">
                Notes
              </h2>
              {canEdit ? (
                <span role="status" className="text-xs text-muted-foreground">
                  {STATE_LABEL[state]}
                </span>
              ) : null}
            </div>
            {live && synced ? (
              <DocumentEditor live={live} canEdit={canEdit} compact />
            ) : (
              <div className="min-h-24 text-sm text-muted-foreground" aria-busy>
                Ouverture des notes…
              </div>
            )}
          </section>

          <Decisions projectId={projectId} detail={detail} />
          <Actions projectId={projectId} detail={detail} />
        </article>
      </div>

      <MeetingDialog
        projectId={projectId}
        meeting={meeting}
        open={editing}
        onOpenChange={setEditing}
      />
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer « {meeting.title} » ?</AlertDialogTitle>
            <AlertDialogDescription>
              Les notes, l’ordre du jour, les décisions et les actions sont effacés pour de bon. Les
              tâches déjà créées restent dans le projet.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                remove.mutate(undefined, { onSuccess: onDeleted })
                setDeleting(false)
              }}
            >
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/** "À venir", "En cours · 18 min", "À terminer" or "Terminée", read from the hours. */
function StatusPill({ detail }: { detail: MeetingDetail }) {
  const { meeting } = detail
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (meeting.status === 'done') return
    const timer = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(timer)
  }, [meeting.status])
  const moment = momentOf(meeting, now)
  const live = moment === 'live'
  const label = live
    ? `En cours · ${elapsedMinutes(new Date(meeting.startsAt), now)} min`
    : { upcoming: 'À venir', past: 'À terminer', done: 'Terminée' }[moment]
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium',
        live ? 'bg-destructive/14 text-red-300' : 'bg-muted text-muted-foreground',
      )}
    >
      <i
        aria-hidden
        className={cn('size-1.5 rounded-full', live ? 'bg-destructive' : 'bg-muted-foreground')}
      />
      {label}
    </span>
  )
}

/** The title, a heading that is also a field: saved when it loses focus. */
function TitleField({
  value,
  disabled,
  onSave,
}: {
  value: string
  disabled: boolean
  onSave: (title: string) => void
}) {
  const [text, setText] = useState(value)
  const save = () => {
    const title = text.trim()
    if (!title) setText(value)
    else if (title !== value) onSave(title)
  }
  return (
    <input
      aria-label="Titre de la réunion"
      value={text}
      readOnly={disabled}
      maxLength={200}
      onChange={(event) => setText(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') {
          setText(value)
          event.stopPropagation()
          event.currentTarget.blur()
        }
      }}
      className="w-full rounded-md bg-transparent text-[28px] font-bold tracking-tight outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"
    />
  )
}

function Attendees({ projectId, detail }: { projectId: string; detail: MeetingDetail }) {
  const { meeting, attendees, people, canEdit } = detail
  const requests = meetingRequests(projectId, meeting.id)
  const save = useMeetingChange(projectId, meeting.id, requests.attendees, (d, list) => ({
    ...d,
    attendees: list.map((entry) => {
      const person = d.people.find((p) => p.id === entry.userId)
      return {
        ...entry,
        name: person?.name ?? '',
        image: person?.image ?? null,
      } satisfies Attendee
    }),
  }))
  const asList = (list: Attendee[]) => list.map(({ userId, status }) => ({ userId, status }))
  const others = people.filter((p) => !attendees.some((a) => a.userId === p.id))

  return (
    <ul aria-label="Participants" className="mt-3.5 flex flex-wrap items-center gap-1.5">
      {attendees.map((attendee) => {
        const chip = (
          <span
            className={cn(
              'inline-flex h-8 items-center gap-2 rounded-full border pr-3 pl-[3px] text-[13px]',
              attendee.status === 'excused' && 'opacity-50',
            )}
          >
            <UserAvatar name={attendee.name} image={attendee.image} size="sm" />
            {attendee.name}
            {attendee.status !== 'invited' ? (
              <span className="text-muted-foreground">
                · {STATUS_LABEL[attendee.status].toLowerCase()}
              </span>
            ) : null}
          </span>
        )
        return (
          <li key={attendee.userId}>
            {canEdit ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <button
                      type="button"
                      aria-label={`${attendee.name}, ${STATUS_LABEL[attendee.status]}`}
                      className="rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    />
                  }
                >
                  {chip}
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  {(['present', 'invited', 'excused'] as const).map((status) => (
                    <DropdownMenuItem
                      key={status}
                      onClick={() =>
                        save.mutate(
                          asList(attendees).map((a) =>
                            a.userId === attendee.userId ? { ...a, status } : a,
                          ),
                        )
                      }
                    >
                      {STATUS_LABEL[status]}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={() =>
                      save.mutate(asList(attendees).filter((a) => a.userId !== attendee.userId))
                    }
                  >
                    Retirer
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              chip
            )}
          </li>
        )
      })}
      {canEdit && others.length > 0 ? (
        <li>
          <Popover>
            <PopoverTrigger
              render={
                <Button
                  variant="outline"
                  size="icon-xs"
                  aria-label="Ajouter un participant"
                  className="size-6 rounded-full border-dashed text-muted-foreground"
                />
              }
            >
              <Plus aria-hidden />
            </PopoverTrigger>
            <PopoverContent align="start" className="w-60 gap-0 p-1">
              {others.map((person) => (
                <button
                  key={person.id}
                  type="button"
                  onClick={() =>
                    save.mutate([...asList(attendees), { userId: person.id, status: 'invited' }])
                  }
                  className="flex h-9 items-center gap-2.5 rounded-lg px-2 text-left text-[13px] outline-none hover:bg-accent focus-visible:bg-accent"
                >
                  <UserAvatar name={person.name} image={person.image} size="sm" />
                  <span className="truncate">{person.name}</span>
                </button>
              ))}
            </PopoverContent>
          </Popover>
        </li>
      ) : null}
    </ul>
  )
}
