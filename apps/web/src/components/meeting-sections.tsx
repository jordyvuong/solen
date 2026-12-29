import { AGENDA_ITEM_MAX, MAX_MEETING_ITEMS } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import { Checkbox } from '@repo/ui/components/checkbox'
import { DateField } from '@repo/ui/components/date-field'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import { Input } from '@repo/ui/components/input'
import { cn } from '@repo/ui/lib/utils'
import { Link } from '@tanstack/react-router'
import { Flag, ListChecks, Plus, UserPlus, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { SlackIcon } from '#components/icons'
import { Shortcut } from '#components/shortcut'
import { UserAvatar } from '#components/user-avatar'
import { api } from '#lib/api'
import { useKeyShortcut } from '#lib/key-shortcut'
import { temporary } from '#lib/meeting-notes'
import { today, useActionEdit } from '#lib/meeting-actions'
import {
  dayOf,
  meetingRequests,
  monthOf,
  useMeetingChange,
  type CarriedAction,
  type MeetingAction,
  type MeetingDetail,
} from '#lib/meetings'
import { formatDay } from '#lib/projects'

/** One row for the three lists: a mark of 16px, the text, what removes it. */
const ROW = 'group flex items-start gap-2.5 py-1.5 text-sm'
const REMOVE =
  '-my-0.5 text-muted-foreground pointer-fine:opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'

const pending = (id: string) => id.startsWith('pending-')

/** "Ajouter une décision" (D): a row that turns into an input; Enter adds, Escape closes. */
function AddRow({
  label,
  keyName,
  placeholder,
  limit,
  full,
  onAdd,
}: {
  label: string
  keyName: string
  placeholder: string
  limit: number
  full: boolean
  onAdd: (text: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  useKeyShortcut(keyName.toLowerCase(), () => setOpen(true), !full)
  if (full) return null
  if (!open) {
    return (
      <button
        type="button"
        aria-keyshortcuts={keyName}
        onClick={() => setOpen(true)}
        className="-mx-2 flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] text-muted-foreground transition-colors outline-none hover:bg-foreground/5 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <Plus aria-hidden className="size-4" />
        {label}
        <Shortcut keys={[keyName]} className="ml-auto" />
      </button>
    )
  }
  const add = () => {
    const value = text.trim()
    if (!value) return
    onAdd(value)
    setText('')
  }
  return (
    <Input
      autoFocus
      aria-label={label}
      value={text}
      maxLength={limit}
      placeholder={placeholder}
      onChange={(event) => setText(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          add()
        } else if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          setText('')
          setOpen(false)
        }
      }}
      onBlur={() => {
        if (!text.trim()) setOpen(false)
      }}
    />
  )
}

function Section({
  id,
  title,
  count,
  aside,
  plain,
  children,
}: {
  id: string
  title: string
  count?: string
  aside?: React.ReactNode
  /** Outside the summary card: a heading of the page rather than a part of the card. */
  plain?: boolean
  children: React.ReactNode
}) {
  return (
    <section aria-labelledby={id} className={cn('flex flex-col gap-1.5', !plain && 'px-4.5 py-4')}>
      <div className="flex min-h-6 items-center gap-2">
        <h2
          id={id}
          className={
            plain ? 'text-base font-semibold' : 'text-[13px] font-semibold text-foreground-2'
          }
        >
          {title}
        </h2>
        {count ? <span className="num text-[13px] text-muted-foreground">{count}</span> : null}
        {aside}
      </div>
      {children}
    </section>
  )
}

interface SectionProps {
  projectId: string
  detail: MeetingDetail
}

export function Agenda({ projectId, detail }: SectionProps) {
  const { meeting, agenda, canEdit } = detail
  const requests = meetingRequests(projectId, meeting.id)
  const add = useMeetingChange(
    projectId,
    meeting.id,
    (title: string) => requests.add('agenda', { title, presenterId: null, done: false }),
    (d, title) => ({
      ...d,
      agenda: [
        ...d.agenda,
        {
          id: temporary(),
          title,
          presenterId: null,
          presenterName: null,
          done: false,
          source: null,
        },
      ],
    }),
  )
  const toggle = useMeetingChange(
    projectId,
    meeting.id,
    ({ id, done }: { id: string; done: boolean }) => requests.change('agenda', id, { done }),
    (d, { id, done }) => ({
      ...d,
      agenda: d.agenda.map((i) => (i.id === id ? { ...i, done } : i)),
    }),
  )
  const drop = useMeetingChange(
    projectId,
    meeting.id,
    (id: string) => requests.drop('agenda', id),
    (d, id) => ({ ...d, agenda: d.agenda.filter((i) => i.id !== id) }),
  )
  return (
    <Section id="meeting-agenda" title="Ordre du jour" plain>
      <ul className="flex flex-col">
        {agenda.map((item) => (
          <li key={item.id} className={ROW}>
            <Checkbox
              className="mt-0.5"
              aria-label={`Point traité : ${item.title}`}
              checked={item.done}
              disabled={!canEdit || pending(item.id)}
              onCheckedChange={(done) => toggle.mutate({ id: item.id, done: Boolean(done) })}
            />
            <span
              className={cn('min-w-0 flex-1 break-words', item.done && 'text-muted-foreground')}
            >
              {item.title}
            </span>
            {item.presenterName ? (
              <span className="text-xs text-muted-foreground">{item.presenterName}</span>
            ) : null}
            {item.source ? (
              <a
                href={item.source.permalink}
                target="_blank"
                rel="noreferrer"
                title={`${item.source.authorName ?? 'Message'} dans #${item.source.channelName}`}
                aria-label={`Voir le message dans Slack : ${item.title}`}
                className="flex-none rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <SlackIcon className="mt-0.5 size-4" />
              </a>
            ) : null}
            {canEdit && !pending(item.id) ? (
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Retirer : ${item.title}`}
                className={REMOVE}
                onClick={() => drop.mutate(item.id)}
              >
                <X aria-hidden />
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {agenda.length === 0 && !canEdit ? (
        <p className="text-sm text-muted-foreground">Pas d’ordre du jour.</p>
      ) : null}
      {canEdit ? (
        <AddRow
          label="Ajouter un point"
          keyName="O"
          placeholder="Un sujet à traiter"
          limit={AGENDA_ITEM_MAX}
          full={agenda.length >= MAX_MEETING_ITEMS}
          onAdd={(title) => add.mutate(title)}
        />
      ) : null}
    </Section>
  )
}

/** Brings the line of the notes a decision or an action was written in into view. */
function showInNotes(blockId: string | null) {
  if (!blockId) return
  const block = document.querySelector(`[data-id="${CSS.escape(blockId)}"]`)
  block?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}

/**
 * The summary of a finished meeting: decisions and actions as the notes say them, with what the text cannot say (who, when, which task).
 */
export function Summary({ projectId, detail }: SectionProps) {
  const { decisions, actions, carried } = detail
  if (decisions.length === 0 && actions.length === 0 && carried.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Aucune décision ni action notée pendant cette réunion.
      </p>
    )
  }
  return (
    <div className="rounded-xl border">
      <Decisions projectId={projectId} detail={detail} />
      <div className="border-t" />
      <Actions projectId={projectId} detail={detail} />
    </div>
  )
}

function Decisions({ projectId, detail }: SectionProps) {
  const { meeting, canEdit, decisions } = detail
  const requests = meetingRequests(projectId, meeting.id)
  const drop = useMeetingChange(
    projectId,
    meeting.id,
    (id: string) => requests.drop('decisions', id),
    (d, id) => ({ ...d, decisions: d.decisions.filter((i) => i.id !== id) }),
  )
  return (
    <Section
      id="meeting-decisions"
      title="Décisions"
      count={decisions.length ? String(decisions.length) : undefined}
    >
      <ul className="flex flex-col">
        {decisions.map((decision) => (
          <li key={decision.id} className={ROW}>
            <Flag aria-hidden className="mt-1 size-3.5 flex-none text-violet-400" />
            <div className="min-w-0 flex-1">
              {decision.blockId ? (
                <button
                  type="button"
                  title="Voir dans les notes"
                  onClick={() => showInNotes(decision.blockId)}
                  className="text-left break-words underline-offset-3 outline-none hover:underline focus-visible:underline"
                >
                  {decision.body}
                </button>
              ) : (
                <p className="break-words">{decision.body}</p>
              )}
              {decision.authorName ? (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Proposée par {decision.authorName}
                </p>
              ) : null}
            </div>
            {canEdit && !pending(decision.id) && !decision.blockId ? (
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Retirer la décision : ${decision.body}`}
                className={REMOVE}
                onClick={() => drop.mutate(decision.id)}
              >
                <X aria-hidden />
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {decisions.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucune décision notée.</p>
      ) : null}
    </Section>
  )
}

/** The actions an earlier meeting of the series left undone, to tick here or on their task. */
export function Carried({ projectId, detail }: SectionProps) {
  const { meeting } = detail
  // An action an earlier meeting left: ticked on its task, or on its own meeting.
  const tickCarried = useMeetingChange(
    projectId,
    meeting.id,
    ({ action, done }: { action: CarriedAction; done: boolean }) =>
      action.task
        ? api(`/projects/${projectId}/tasks/${action.task.id}`, {
            method: 'PATCH',
            body: { status: done ? 'done' : 'todo' },
          })
        : meetingRequests(projectId, action.from.id).setDone(action.id, done),
    (d, { action, done }) => ({
      ...d,
      carried: d.carried.map((a) => (a.id === action.id ? { ...a, done } : a)),
    }),
  )
  const carry = (action: CarriedAction, done: boolean) =>
    tickCarried.mutate(
      { action, done },
      {
        onSuccess: () => {
          if (done) {
            toast('Action terminée', {
              action: { label: 'Annuler', onClick: () => carry(action, false) },
            })
          }
        },
      },
    )
  if (detail.carried.length === 0) return null
  return (
    <Section id="meeting-carried" title="Reportées des réunions précédentes" plain>
      <ul className="flex flex-col">
        {detail.carried.map((action) => (
          <li key={action.id} className={cn(ROW, 'flex-col gap-1')}>
            <div className="flex w-full items-start gap-2.5">
              <Checkbox
                className="mt-0.5"
                aria-label={`Fait : ${action.body}`}
                checked={action.done}
                disabled={!detail.canPlan}
                onCheckedChange={(done) => carry(action, Boolean(done))}
              />
              <span
                className={cn(
                  'min-w-0 flex-1 break-words',
                  action.done && 'text-muted-foreground line-through',
                )}
              >
                {action.body}
              </span>
            </div>
            <div className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 pl-6.5 text-xs text-muted-foreground">
              <span>
                Du {dayOf(action.from.startsAt)} {monthOf(action.from.startsAt)}
              </span>
              {action.assigneeName ? <span>· {action.assigneeName}</span> : null}
              {action.dueDate ? (
                <span className="num">· pour le {formatDay(action.dueDate)}</span>
              ) : null}
              <span className="flex-1" />
              {action.task ? (
                <Link
                  to="/projets/$projectId/taches"
                  params={{ projectId }}
                  search={{ tache: action.task.key }}
                  className="rounded-md border px-2 py-0.5 text-xs font-medium text-foreground-2 hover:bg-foreground/5"
                >
                  {action.task.key}
                </Link>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </Section>
  )
}

function Actions({ projectId, detail }: SectionProps) {
  const { meeting, actions, canEdit } = detail
  const requests = meetingRequests(projectId, meeting.id)
  const { change, team } = useActionEdit(projectId, detail)
  // Once a task stands for the action, ticking it moves the task.
  const tick = useMeetingChange(
    projectId,
    meeting.id,
    ({ action, done }: { action: MeetingAction; done: boolean }) =>
      action.task
        ? api(`/projects/${projectId}/tasks/${action.task.id}`, {
            method: 'PATCH',
            body: { status: done ? 'done' : 'todo' },
          })
        : requests.change('actions', action.id, { done }),
    (d, { action, done }) => ({
      ...d,
      actions: d.actions.map((a) => (a.id === action.id ? { ...a, done } : a)),
    }),
  )
  const drop = useMeetingChange(
    projectId,
    meeting.id,
    (id: string) => requests.drop('actions', id),
    (d, id) => ({ ...d, actions: d.actions.filter((a) => a.id !== id) }),
  )
  const makeTask = useMeetingChange(projectId, meeting.id, (id: string) => requests.makeTask(id))
  const makeAll = useMeetingChange(projectId, meeting.id, () => requests.makeAllTasks())
  const without = actions.filter((a) => !a.task && !pending(a.id)).length

  const ticked = actions.filter((a) => a.done).length
  return (
    <Section
      id="meeting-actions"
      title="Actions"
      count={actions.length ? `${ticked}/${actions.length} faites` : undefined}
      aside={
        canEdit && without > 1 ? (
          <Button variant="ghost" size="xs" className="ml-auto" onClick={() => makeAll.mutate()}>
            <ListChecks aria-hidden />
            Tout créer en tâches
          </Button>
        ) : null
      }
    >
      <ul className="flex flex-col">
        {actions.map((action) => {
          const locked = !canEdit || Boolean(action.task) || pending(action.id)
          const late = !action.done && Boolean(action.dueDate) && action.dueDate! < today()
          return (
            <li key={action.id} className="group flex min-h-9 items-center gap-3 py-0.5 text-sm">
              <Checkbox
                aria-label={`Fait : ${action.body}`}
                checked={action.done}
                disabled={!canEdit || pending(action.id)}
                onCheckedChange={(done) => tick.mutate({ action, done: Boolean(done) })}
              />
              {action.blockId ? (
                <button
                  type="button"
                  title="Voir dans les notes"
                  onClick={() => showInNotes(action.blockId)}
                  className={cn(
                    'min-w-0 flex-1 truncate text-left outline-none hover:underline focus-visible:underline',
                    action.done && 'text-muted-foreground line-through',
                  )}
                >
                  {action.body}
                </button>
              ) : (
                <span
                  className={cn(
                    'min-w-0 flex-1 truncate',
                    action.done && 'text-muted-foreground line-through',
                  )}
                >
                  {action.body}
                </span>
              )}
              <Assignee
                action={action}
                team={team}
                disabled={locked}
                onPick={(assigneeId) => change.mutate({ id: action.id, assigneeId })}
              />
              <Due
                action={action}
                late={late}
                disabled={locked}
                onChange={(dueDate) => change.mutate({ id: action.id, dueDate })}
              />
              {action.task ? (
                <Link
                  to="/projets/$projectId/taches"
                  params={{ projectId }}
                  search={{ tache: action.task.key }}
                  className="num text-xs text-foreground-2 underline decoration-border underline-offset-3 hover:decoration-current"
                >
                  {action.task.key}
                </Link>
              ) : canEdit && !pending(action.id) ? (
                <Button variant="outline" size="xs" onClick={() => makeTask.mutate(action.id)}>
                  Créer la tâche
                </Button>
              ) : null}
              {canEdit && !action.task && !pending(action.id) && !action.blockId ? (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Retirer l’action : ${action.body}`}
                  className={REMOVE}
                  onClick={() => drop.mutate(action.id)}
                >
                  <X aria-hidden />
                </Button>
              ) : null}
            </li>
          )
        })}
      </ul>
      {actions.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucune action notée.</p>
      ) : null}
    </Section>
  )
}

export function Assignee({
  action,
  team,
  disabled,
  onPick,
}: {
  action: MeetingAction
  team: MeetingDetail['people']
  disabled: boolean
  onPick: (assigneeId: string | null) => void
}) {
  const who = action.assigneeName ? (
    <UserAvatar name={action.assigneeName} image={action.assigneeImage} size="sm" />
  ) : (
    <span className="text-xs text-muted-foreground">Sans responsable</span>
  )
  if (disabled) {
    return (
      <span title={action.assigneeName ?? undefined} className="flex items-center">
        {who}
      </span>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            title={action.assigneeName ?? 'Choisir un responsable'}
            className="-ml-1 text-muted-foreground"
            aria-label={`Responsable : ${action.assigneeName ?? 'aucun'}`}
          />
        }
      >
        {action.assigneeName ? who : <UserPlus aria-hidden />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {team.map((person) => (
          <DropdownMenuItem key={person.id} onClick={() => onPick(person.id)}>
            <UserAvatar name={person.name} image={person.image} size="sm" />
            {person.name}
          </DropdownMenuItem>
        ))}
        {action.assigneeId ? (
          <DropdownMenuItem onClick={() => onPick(null)}>Sans responsable</DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function Due({
  action,
  late,
  disabled,
  onChange,
}: {
  action: MeetingAction
  late: boolean
  disabled: boolean
  onChange: (dueDate: string | null) => void
}) {
  if (disabled) {
    return action.dueDate ? (
      <span className={cn('num text-xs', late ? 'text-red-300' : 'text-muted-foreground')}>
        {late ? 'En retard · ' : ''}
        {formatDay(action.dueDate)}
      </span>
    ) : null
  }
  return (
    <DateField
      hideLabel
      label={`Échéance : ${action.body}`}
      placeholder="Échéance"
      className={cn(
        'w-auto [&_button]:h-6 [&_button]:gap-1.5 [&_button]:border-transparent [&_button]:bg-transparent [&_button]:px-1.5 [&_button]:text-xs dark:[&_button]:border-transparent dark:[&_button]:bg-transparent',
        late && '[&_button]:text-red-300',
      )}
      value={action.dueDate ?? ''}
      onChange={(date) => onChange(date || null)}
    />
  )
}
