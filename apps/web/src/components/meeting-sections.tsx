import { ACTION_MAX, AGENDA_ITEM_MAX, DECISION_MAX, MAX_MEETING_ITEMS } from '@repo/core'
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
import { Shortcut } from '#components/shortcut'
import { UserAvatar } from '#components/user-avatar'
import { api } from '#lib/api'
import { useKeyShortcut } from '#lib/key-shortcut'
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
  '-my-0.5 text-muted-foreground opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'

const pending = (id: string) => id.startsWith('pending-')
const temporary = () => `pending-${crypto.randomUUID()}`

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
  aside,
  children,
}: {
  id: string
  title: string
  aside?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={id} className="text-sm font-semibold">
          {title}
        </h2>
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
        { id: temporary(), title, presenterId: null, presenterName: null, done: false },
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
    <Section id="meeting-agenda" title="Ordre du jour">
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

export function Decisions({ projectId, detail }: SectionProps) {
  const { meeting, decisions, canEdit } = detail
  const requests = meetingRequests(projectId, meeting.id)
  const add = useMeetingChange(
    projectId,
    meeting.id,
    (body: string) => requests.add('decisions', { body }),
    (d, body) => ({
      ...d,
      decisions: [...d.decisions, { id: temporary(), body, authorId: null, authorName: null }],
    }),
  )
  const drop = useMeetingChange(
    projectId,
    meeting.id,
    (id: string) => requests.drop('decisions', id),
    (d, id) => ({ ...d, decisions: d.decisions.filter((i) => i.id !== id) }),
  )
  return (
    <Section id="meeting-decisions" title="Décisions">
      <ul className="flex flex-col">
        {decisions.map((decision) => (
          <li key={decision.id} className={ROW}>
            <Flag aria-hidden className="mt-0.5 size-4 flex-none text-violet-400" />
            <div className="min-w-0 flex-1">
              <p className="break-words">{decision.body}</p>
              {decision.authorName ? (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Proposée par {decision.authorName}
                </p>
              ) : null}
            </div>
            {canEdit && !pending(decision.id) ? (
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
      {decisions.length === 0 && !canEdit ? (
        <p className="text-sm text-muted-foreground">Aucune décision.</p>
      ) : null}
      {canEdit ? (
        <AddRow
          label="Ajouter une décision"
          keyName="D"
          placeholder="Ce qui a été décidé"
          limit={DECISION_MAX}
          full={decisions.length >= MAX_MEETING_ITEMS}
          onAdd={(body) => add.mutate(body)}
        />
      ) : null}
    </Section>
  )
}

export function Actions({ projectId, detail }: SectionProps) {
  const { meeting, actions, people, canEdit } = detail
  const requests = meetingRequests(projectId, meeting.id)
  const team = people.filter((person) => person.role !== 'guest')
  const add = useMeetingChange(
    projectId,
    meeting.id,
    (body: string) =>
      requests.add('actions', { body, assigneeId: null, dueDate: null, done: false }),
    (d, body) => ({
      ...d,
      actions: [
        ...d.actions,
        {
          id: temporary(),
          body,
          assigneeId: null,
          assigneeName: null,
          assigneeImage: null,
          dueDate: null,
          done: false,
          task: null,
        },
      ],
    }),
  )
  const change = useMeetingChange(
    projectId,
    meeting.id,
    ({ id, ...body }: { id: string } & Record<string, unknown>) =>
      requests.change('actions', id, body),
    (d, { id, ...body }) => ({
      ...d,
      actions: d.actions.map((a) => {
        if (a.id !== id) return a
        const assignee =
          'assigneeId' in body ? (team.find((p) => p.id === body.assigneeId) ?? null) : undefined
        return {
          ...a,
          ...(typeof body.done === 'boolean' && { done: body.done }),
          ...('dueDate' in body && { dueDate: body.dueDate as string | null }),
          ...(assignee !== undefined && {
            assigneeId: assignee?.id ?? null,
            assigneeName: assignee?.name ?? null,
            assigneeImage: assignee?.image ?? null,
          }),
        }
      }),
    }),
  )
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
  const makeTask = useMeetingChange(projectId, meeting.id, (id: string) => requests.makeTask(id))
  const makeAll = useMeetingChange(projectId, meeting.id, () => requests.makeAllTasks())
  const without = actions.filter((a) => !a.task && !pending(a.id)).length

  return (
    <Section
      id="meeting-actions"
      title="Actions"
      aside={
        without > 1 && canEdit ? (
          <Button variant="ghost" size="xs" onClick={() => makeAll.mutate()}>
            <ListChecks aria-hidden />
            Tout créer en tâches
          </Button>
        ) : null
      }
    >
      {detail.carried.length > 0 ? (
        <div className="mb-1">
          <h3 className="text-xs text-muted-foreground">Reportées des réunions précédentes</h3>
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
        </div>
      ) : null}
      <ul className="flex flex-col">
        {actions.map((action) => (
          <li key={action.id} className={cn(ROW, 'flex-col gap-1')}>
            <div className="flex w-full items-start gap-2.5">
              <Checkbox
                className="mt-0.5"
                aria-label={`Fait : ${action.body}`}
                checked={action.done}
                disabled={!canEdit || pending(action.id)}
                onCheckedChange={(done) => tick.mutate({ action, done: Boolean(done) })}
              />
              <span
                className={cn(
                  'min-w-0 flex-1 break-words',
                  action.done && 'text-muted-foreground line-through',
                )}
              >
                {action.body}
              </span>
              {canEdit && !action.task && !pending(action.id) ? (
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
            </div>
            <div className="flex w-full flex-wrap items-center gap-1.5 pl-6.5">
              <Assignee
                action={action}
                team={team}
                disabled={!canEdit || Boolean(action.task) || pending(action.id)}
                onPick={(assigneeId) => change.mutate({ id: action.id, assigneeId })}
              />
              <Due
                action={action}
                disabled={!canEdit || Boolean(action.task) || pending(action.id)}
                onChange={(dueDate) => change.mutate({ id: action.id, dueDate })}
              />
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
              ) : canEdit && !pending(action.id) ? (
                <Button variant="outline" size="xs" onClick={() => makeTask.mutate(action.id)}>
                  Créer la tâche
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {actions.length === 0 && !canEdit ? (
        <p className="text-sm text-muted-foreground">Aucune action.</p>
      ) : null}
      {canEdit ? (
        <AddRow
          label="Ajouter une action"
          keyName="A"
          placeholder="Ce qui reste à faire"
          limit={ACTION_MAX}
          full={actions.length >= MAX_MEETING_ITEMS}
          onAdd={(body) => add.mutate(body)}
        />
      ) : null}
    </Section>
  )
}

function Assignee({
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

function Due({
  action,
  disabled,
  onChange,
}: {
  action: MeetingAction
  disabled: boolean
  onChange: (dueDate: string | null) => void
}) {
  if (disabled) {
    return action.dueDate ? (
      <span className="num w-20 text-xs text-muted-foreground">{formatDay(action.dueDate)}</span>
    ) : null
  }
  return (
    <DateField
      hideLabel
      label={`Échéance : ${action.body}`}
      placeholder="Échéance"
      className="w-auto [&_button]:h-6 [&_button]:gap-1.5 [&_button]:border-transparent [&_button]:bg-transparent [&_button]:px-1.5 [&_button]:text-xs dark:[&_button]:border-transparent dark:[&_button]:bg-transparent"
      value={action.dueDate ?? ''}
      onChange={(date) => onChange(date || null)}
    />
  )
}
