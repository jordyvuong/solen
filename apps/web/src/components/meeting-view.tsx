import type { MeetingStatus, NoteItem } from '@repo/core'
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
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MapPin, MoreHorizontal, Plus, Repeat } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { showUndoToast } from '#components/undo-toast'
import { DocumentEditor } from '#components/document-editor'
import { MeetingDialog } from '#components/meeting-dialog'
import { MinutesDialog } from '#components/meeting-minutes-dialog'
import { NextMeeting } from '#components/meeting-next'
import { Agenda, Carried, Summary } from '#components/meeting-sections'
import { SlackIcon } from '#components/icons'
import { UserAvatar } from '#components/user-avatar'
import { useLiveDocument } from '#lib/live-document'
import { addNoteLine, withNoteItems } from '#lib/meeting-notes'
import { useKeyShortcut } from '#lib/key-shortcut'
import {
  CADENCE_LABEL,
  meetingQuery,
  meetingsQuery,
  meetingsKey,
  meetingRequests,
  momentOf,
  runningMinutes,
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

/**
 * A meeting open. The notes are the page; the agenda, the decisions and the actions stand
 * beside them (under them when the view is narrow).
 */
export function MeetingView({
  projectId,
  meetingId,
  onDeleted,
  onOpen,
}: {
  projectId: string
  meetingId: string
  onDeleted: () => void
  /** Goes to another meeting (the one just prepared). */
  onOpen: (meetingId: string) => void
}) {
  const { data: detail, error } = useQuery(meetingQuery(projectId, meetingId))
  if (error && !detail) {
    return <p className="p-8 text-sm text-muted-foreground">{errorMessage(error)}</p>
  }
  if (!detail) return <div className="flex-1" aria-busy />
  return <Loaded projectId={projectId} detail={detail} onDeleted={onDeleted} onOpen={onOpen} />
}

function Loaded({
  projectId,
  detail: served,
  onDeleted,
  onOpen,
}: {
  projectId: string
  detail: MeetingDetail
  onDeleted: () => void
  onOpen: (meetingId: string) => void
}) {
  /** What the notes say right now: the panel shows it before the server has saved. */
  const [items, setItems] = useState<NoteItem[] | null>(null)
  const detail = useMemo(() => withNoteItems(served, items), [served, items])
  const { meeting, canEdit } = detail
  useKeyShortcut('d', () => addNoteLine('decision'), canEdit)
  useKeyShortcut('a', () => addNoteLine('action'), canEdit)
  const requests = meetingRequests(projectId, meeting.id)
  const { live, synced, state, collaborators } = useLiveDocument(meeting.documentId)
  const [editing, setEditing] = useState(false)
  /** The review of the minutes: before finishing (and sending), or to send them again. */
  const [minutes, setMinutes] = useState<'finish' | 'send' | null>(null)

  const move = useMeetingChange(
    projectId,
    meeting.id,
    ({ status }: { status: MeetingStatus }) => requests.status(status),
    (d, { status }) => ({
      ...d,
      meeting: {
        ...d.meeting,
        status,
        startedAt: status === 'planned' ? null : (d.meeting.startedAt ?? new Date().toISOString()),
        finishedAt: status === 'done' ? new Date().toISOString() : null,
      },
    }),
  )
  const rename = useMeetingChange(
    projectId,
    meeting.id,
    (title: string) => requests.update({ title }),
    (d, title) => ({ ...d, meeting: { ...d.meeting, title } }),
  )
  /** Someone to mail them to, or a channel to publish them in. */
  const sendable = detail.attendees.length > 0 || Boolean(detail.slack?.proposed)
  /** Finishing: through the review of the minutes when they can go somewhere, else at once. */
  function finish() {
    if (sendable) setMinutes('finish')
    else move.mutate({ status: 'done' })
  }
  const remove = useMeetingChange(projectId, meeting.id, requests.remove)
  const queryClient = useQueryClient()
  /** To the trash at once, with a toast to undo (DESIGN.md: what can be undone asks nothing). */
  function deleteMeeting() {
    remove.mutate(undefined, {
      onSuccess: () => {
        // Out of the list at once, so the page does not show it again while it reloads.
        queryClient.setQueryData(meetingsQuery(projectId).queryKey, (list) =>
          list ? { ...list, meetings: list.meetings.filter((m) => m.id !== meeting.id) } : list,
        )
        onDeleted()
        showUndoToast({
          title: 'Réunion supprimée',
          description: meeting.title,
          onUndo: async () => {
            try {
              await requests.restore()
              await queryClient.invalidateQueries({ queryKey: meetingsKey(projectId) })
              onOpen(meeting.id)
            } catch (error) {
              toast.error(errorMessage(error))
            }
          },
        })
      },
    })
  }

  return (
    <div className="@container flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex h-[52px] flex-none items-center gap-2.5 border-b px-4 sm:px-6">
        <StatusPill detail={detail} />
        <span className="truncate text-[13px] text-muted-foreground" role="status">
          {meeting.status === 'done'
            ? meeting.minutesSentAt
              ? `Compte rendu envoyé le ${sentLabel(meeting.minutesSentAt)}`
              : null
            : meeting.status === 'live' && collaborators.length > 0
              ? `${collaborators.length + 1} personnes rédigent`
              : canEdit
                ? STATE_LABEL[state]
                : null}
        </span>
        <span className="flex-1" />
        {/* One main action for where the meeting stands; the rest is in the menu. */}
        {meeting.status === 'live' ? (
          <NextMeeting projectId={projectId} detail={detail} onOpen={onOpen} variant="outline" />
        ) : null}
        {canEdit ? (
          <>
            {meeting.status === 'planned' ? (
              <Button size="sm" onClick={() => move.mutate({ status: 'live' })}>
                Démarrer la réunion
              </Button>
            ) : meeting.status === 'live' ? (
              <Button size="sm" onClick={finish}>
                {sendable ? 'Terminer et envoyer' : 'Terminer la réunion'}
              </Button>
            ) : (
              <>
                <NextMeeting
                  projectId={projectId}
                  detail={detail}
                  onOpen={onOpen}
                  variant="outline"
                />
                <Button variant="outline" size="sm" onClick={() => move.mutate({ status: 'live' })}>
                  Rouvrir
                </Button>
              </>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button variant="ghost" size="icon-sm" aria-label="Plus d’actions" />}
              >
                <MoreHorizontal aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onClick={() => setEditing(true)}>
                  Modifier la réunion
                </DropdownMenuItem>
                {meeting.status === 'planned' ? (
                  <DropdownMenuItem onClick={finish}>Terminer sans démarrer</DropdownMenuItem>
                ) : null}
                {meeting.status === 'done' && (sendable || detail.slack?.canChoose) ? (
                  <DropdownMenuItem onClick={() => setMinutes('send')}>
                    {meeting.minutesSentAt || detail.slack?.publication
                      ? 'Renvoyer le compte rendu'
                      : 'Envoyer le compte rendu'}
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={deleteMeeting}>
                  Supprimer la réunion
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        ) : null}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <article className="mx-auto flex min-h-full max-w-[760px] flex-col gap-7 px-5 pt-8 pb-16 sm:px-10">
          <div>
            <TitleField
              key={meeting.title}
              value={meeting.title}
              disabled={!canEdit}
              onSave={(title) => rename.mutate(title)}
            />
            <p className="num mt-2 flex flex-wrap items-center gap-x-3 text-[13px] text-muted-foreground">
              {whenLabel(meeting.startsAt, meeting.endsAt)}
              {detail.series ? (
                <span className="flex items-center gap-1">
                  <Repeat aria-hidden className="size-3.5" />
                  {CADENCE_LABEL[detail.series.cadence]}
                </span>
              ) : null}
              {meeting.location ? (
                <span className="flex items-center gap-1">
                  <MapPin aria-hidden className="size-3.5" />
                  {meeting.location}
                </span>
              ) : null}
              <Publication slack={detail.slack} />
            </p>
            <Attendees projectId={projectId} detail={detail} />
          </div>

          <Carried projectId={projectId} detail={detail} />
          {meeting.status === 'done' ? <Summary projectId={projectId} detail={detail} /> : null}
          {detail.agenda.length > 0 || canEdit ? (
            <Agenda projectId={projectId} detail={detail} />
          ) : null}

          <section
            aria-labelledby="meeting-notes"
            className="meeting-notes flex min-h-72 flex-1 flex-col"
          >
            <h2 id="meeting-notes" className="sr-only">
              Notes
            </h2>
            {live && synced ? (
              <DocumentEditor live={live} canEdit={canEdit} meeting={{ onItems: setItems }} fill />
            ) : (
              <div className="text-sm text-muted-foreground" aria-busy>
                Ouverture des notes…
              </div>
            )}
          </section>
        </article>
      </div>

      <MeetingDialog
        projectId={projectId}
        meeting={meeting}
        open={editing}
        onOpenChange={setEditing}
      />
      {minutes ? (
        <MinutesDialog
          projectId={projectId}
          detail={detail}
          finishing={minutes === 'finish'}
          onClose={() => setMinutes(null)}
          onFinish={() => move.mutate({ status: 'done' })}
        />
      ) : null}
    </div>
  )
}

const sentLabel = (iso: string) =>
  new Date(iso).toLocaleString('fr-FR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })

const PUBLICATION_LABEL = {
  published: 'Publié dans',
  pending: 'Publication en cours dans',
  failed: 'Non publié dans',
} as const

/** The Slack channel the minutes went to, and how that went. */
function Publication({ slack }: { slack: MeetingDetail['slack'] }) {
  if (!slack?.publication) return null
  const { state, channelName } = slack.publication
  return (
    <span className={cn('flex items-center gap-1', state === 'failed' && 'text-warning')}>
      <SlackIcon className="size-3.5" />
      {PUBLICATION_LABEL[state]} # {channelName}
    </span>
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
    ? `En cours · ${runningMinutes(meeting, now)} min`
    : { upcoming: 'À venir', due: 'À démarrer', overdue: 'À terminer', done: 'Terminée' }[moment]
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
