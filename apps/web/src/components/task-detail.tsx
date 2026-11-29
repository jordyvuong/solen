import {
  CHECKLIST_LABEL_MAX,
  COMMENT_BODY_MAX,
  MAX_TASK_LABELS,
  TASK_DESCRIPTION_MAX,
  TASK_LABEL_MAX,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TASK_TITLE_MAX,
  type TaskPriority,
  type TaskStatus,
} from '@repo/core'
import { Button } from '@repo/ui/components/button'
import { Checkbox } from '@repo/ui/components/checkbox'
import { DateField } from '@repo/ui/components/date-field'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import { Kbd } from '@repo/ui/components/kbd'
import { Popover, PopoverContent, PopoverTrigger } from '@repo/ui/components/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@repo/ui/components/select'
import { Textarea } from '@repo/ui/components/textarea'
import { cn } from '@repo/ui/lib/utils'
import { useQuery } from '@tanstack/react-query'
import { Check, Link2, MoreHorizontal, Plus, X } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { SoonTag } from '#components/app-shell/soon'
import { FilesFolderIcon } from '#components/icons'
import { UserAvatar } from '#components/user-avatar'
import { api } from '#lib/api'
import { formatDay, phaseColor, type Project } from '#lib/projects'
import {
  dueLabel,
  labelTint,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  taskQuery,
  useTaskChange,
  whenLabel,
  type TaskComment,
  type TaskDetail as Detail,
  type TaskEvent,
  type TaskSummary,
} from '#lib/tasks'
import { StatusMark } from './task-board'

const NONE = '__none'

/**
 * The detail panel of the Tâches mockup: title and description, the fields,
 * sub-tasks, what it waits on, files, then its activity and comments. Every
 * change shows at once and is sent in the background.
 */
export function TaskDetail({
  project,
  taskId,
  tasks,
  meId,
  canEdit,
  canComment,
  onClose,
  onDelete,
}: {
  project: Project
  taskId: string
  /** The project's tasks, for dependencies and labels. */
  tasks: TaskSummary[]
  meId: string
  canEdit: boolean
  canComment: boolean
  onClose: () => void
  onDelete: (task: Detail) => void
}) {
  const { data: task } = useQuery(taskQuery(project.id, taskId))
  const change = useTaskChange(project.id)
  const base = `/projects/${project.id}/tasks/${taskId}`

  if (!task) {
    return (
      <PanelFrame keyLabel={tasks.find((t) => t.id === taskId)?.key ?? ''} onClose={onClose}>
        <div className="flex flex-col gap-3 p-5" aria-busy="true">
          <div className="h-6 w-3/4 animate-pulse rounded bg-foreground/6" />
          <div className="h-4 w-1/2 animate-pulse rounded bg-foreground/6" />
        </div>
      </PanelFrame>
    )
  }

  /** A change to the task's fields, on the board and in the panel. */
  function patch(fields: Partial<Detail>, board: Partial<TaskSummary> = fields as never) {
    change.mutate({
      board: (list) => list.map((t) => (t.id === taskId ? { ...t, ...board } : t)),
      detail: { taskId, apply: (t) => ({ ...t, ...fields }) },
      request: () => api(base, { method: 'PATCH', body: fields }),
    })
  }

  const phase = project.phases.find((p) => p.id === task.phaseId)
  const criteria = phase?.criteria ?? []
  const due = task.dueDate ? dueLabel(task.dueDate, task.status) : null
  const people = project.members

  async function copyLink() {
    const url = `${window.location.origin}/projets/${project.id}/taches?tache=${task?.key}`
    try {
      await navigator.clipboard.writeText(url)
      toast.success('Lien copié')
    } catch {
      toast.error('Le lien n’a pas pu être copié.')
    }
  }

  return (
    <PanelFrame
      keyLabel={task.key}
      onClose={onClose}
      actions={
        <>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Copier le lien"
            onClick={() => void copyLink()}
          >
            <Link2 aria-hidden />
          </Button>
          {canEdit ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button variant="ghost" size="icon" aria-label="Plus d’actions" />}
              >
                <MoreHorizontal aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem variant="destructive" onClick={() => onDelete(task)}>
                  Supprimer la tâche
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-[22px] overflow-y-auto p-5">
        <div className="flex flex-col gap-2.5">
          <TitleField
            key={`title-${task.title}`}
            value={task.title}
            disabled={!canEdit}
            onSave={(title) => patch({ title })}
          />
          <DescriptionField
            key={`description-${task.description ?? ''}`}
            value={task.description ?? ''}
            disabled={!canEdit}
            onSave={(description) =>
              patch(
                { description: description || null },
                { description: description ? description.slice(0, 200) : null },
              )
            }
          />
        </div>

        <dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px]">
          <Row label="Statut">
            <FieldSelect
              label="Statut"
              disabled={!canEdit}
              value={task.status}
              items={TASK_STATUSES.map((status) => ({
                value: status,
                label: TASK_STATUS_LABELS[status],
              }))}
              render={(value) => (
                <>
                  <StatusMark status={value as TaskStatus} />
                  {TASK_STATUS_LABELS[value as TaskStatus]}
                </>
              )}
              onChange={(status) => patch({ status: status as TaskStatus })}
            />
          </Row>
          <Row label="Responsable">
            <FieldSelect
              label="Responsable"
              disabled={!canEdit}
              value={task.assigneeId ?? NONE}
              items={[
                { value: NONE, label: 'Personne' },
                ...people.map((member) => ({ value: member.userId, label: member.name })),
              ]}
              render={(value) => {
                const member = people.find((m) => m.userId === value)
                return member ? (
                  <>
                    <UserAvatar name={member.name} image={member.image} size="sm" />
                    {member.userId === meId ? `${member.name} (moi)` : member.name}
                  </>
                ) : (
                  <span className="text-muted-foreground">Personne</span>
                )
              }}
              onChange={(value) => patch({ assigneeId: value === NONE ? null : value })}
            />
          </Row>
          <Row label="Échéance">
            <div className="flex min-w-0 items-center gap-1">
              <DateField
                label="Échéance"
                hideLabel
                value={task.dueDate ?? ''}
                placeholder="Aucune"
                onChange={(dueDate) => canEdit && patch({ dueDate: dueDate || null })}
                className={cn(
                  'min-w-0 flex-1 [&_button]:h-[30px] [&_button]:border-transparent [&_button]:bg-transparent [&_button]:px-2 [&_button]:text-[13px] [&_button]:hover:bg-foreground/5 dark:[&_button]:border-transparent dark:[&_button]:bg-transparent dark:[&_button]:hover:bg-foreground/5',
                  due?.late && '[&_button]:text-destructive-soft',
                  !canEdit && 'pointer-events-none',
                )}
              />
              {task.dueDate && canEdit ? (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Retirer l’échéance"
                  onClick={() => patch({ dueDate: null })}
                >
                  <X aria-hidden />
                </Button>
              ) : null}
            </div>
          </Row>
          <Row label="Priorité">
            <FieldSelect
              label="Priorité"
              disabled={!canEdit}
              value={task.priority}
              items={TASK_PRIORITIES.map((priority) => ({
                value: priority,
                label: TASK_PRIORITY_LABELS[priority],
              }))}
              render={(value) => (
                <span className={cn(value === 'none' && 'text-muted-foreground')}>
                  {TASK_PRIORITY_LABELS[value as TaskPriority]}
                </span>
              )}
              onChange={(priority) => patch({ priority: priority as TaskPriority })}
            />
          </Row>
          <Row label="Étape">
            <FieldSelect
              label="Étape"
              disabled={!canEdit}
              value={task.phaseId ?? NONE}
              items={[
                { value: NONE, label: 'Aucune étape' },
                ...project.phases.map((p) => ({ value: p.id, label: p.name })),
              ]}
              render={(value) => {
                const p = project.phases.find((item) => item.id === value)
                return p ? (
                  <>
                    <span
                      aria-hidden
                      className="size-2 rounded-full"
                      style={{ background: phaseColor(p.position) }}
                    />
                    {p.name}
                  </>
                ) : (
                  <span className="text-muted-foreground">Aucune étape</span>
                )
              }}
              // Another phase drops the criterion of the former one (the API does the same).
              onChange={(value) =>
                patch({ phaseId: value === NONE ? null : value, criterionId: null })
              }
            />
          </Row>
          {phase ? (
            <Row label="Critère lié">
              <FieldSelect
                label="Critère lié"
                disabled={!canEdit || criteria.length === 0}
                value={task.criterionId ?? NONE}
                items={[
                  { value: NONE, label: criteria.length > 0 ? 'Aucun' : 'Aucun critère' },
                  ...criteria.map((c) => ({ value: c.id, label: c.label })),
                ]}
                render={(value) => {
                  const c = criteria.find((item) => item.id === value)
                  return c ? (
                    <>
                      <CheckDot done={c.status === 'checked'} />
                      <span className="truncate">{c.label}</span>
                    </>
                  ) : (
                    <span className="text-muted-foreground">
                      {criteria.length > 0 ? 'Aucun' : 'Aucun critère dans cette étape'}
                    </span>
                  )
                }}
                onChange={(value) => patch({ criterionId: value === NONE ? null : value })}
              />
            </Row>
          ) : null}
          <Row label="Étiquettes">
            <LabelsField
              value={task.labels}
              known={[...new Set(tasks.flatMap((t) => t.labels))].sort((a, b) =>
                a.localeCompare(b, 'fr'),
              )}
              disabled={!canEdit}
              onChange={(labels) => patch({ labels })}
            />
          </Row>
        </dl>

        <Checklist task={task} base={base} canEdit={canEdit} projectId={project.id} />
        <Dependencies
          task={task}
          tasks={tasks}
          base={base}
          canEdit={canEdit}
          projectId={project.id}
        />

        <section aria-labelledby="task-files" className="flex flex-col gap-2">
          <h3 id="task-files" className="flex items-center gap-2 text-sm font-semibold">
            Fichiers
            <SoonTag className="ml-0" />
          </h3>
          <p className="flex items-center gap-2.5 text-[13px] text-muted-foreground">
            <FilesFolderIcon className="size-5 opacity-60" />
            Les fichiers du projet arrivent avec la prochaine version.
          </p>
        </section>

        <Activity task={task} project={project} meId={meId} base={base} canComment={canComment} />
      </div>
      {canComment ? (
        <CommentComposer
          projectId={project.id}
          taskId={taskId}
          base={base}
          me={people.find((m) => m.userId === meId)}
        />
      ) : null}
    </PanelFrame>
  )
}

/** The panel's frame: number and actions on top, the body scrolling, the composer below. */
function PanelFrame({
  keyLabel,
  actions,
  onClose,
  children,
}: {
  keyLabel: string
  actions?: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-[52px] flex-none items-center gap-2 border-b pr-4 pl-5">
        <span className="num text-[13px] text-subtle">{keyLabel}</span>
        <span className="ml-auto flex gap-1">
          {actions}
          <Button
            variant="ghost"
            size="icon"
            aria-label="Fermer le détail (Échap)"
            onClick={onClose}
          >
            <X aria-hidden />
          </Button>
        </span>
      </div>
      {children}
    </div>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="leading-[30px] text-muted-foreground">{label}</dt>
      <dd className="flex min-h-[30px] min-w-0 items-center">{children}</dd>
    </>
  )
}

/** A field of the panel: its value as text, a menu to change it. */
function FieldSelect({
  label,
  value,
  items,
  render,
  disabled,
  onChange,
}: {
  label: string
  value: string
  items: { value: string; label: string }[]
  render: (value: string) => ReactNode
  disabled?: boolean
  onChange: (value: string) => void
}) {
  return (
    <Select
      items={items}
      value={value}
      disabled={disabled}
      onValueChange={(next) => next !== null && next !== value && onChange(next)}
    >
      <SelectTrigger
        size="sm"
        aria-label={label}
        className="h-[30px] max-w-full min-w-0 gap-2 border-transparent bg-transparent px-2 text-[13px] hover:bg-foreground/5 disabled:opacity-100 dark:bg-transparent [&>svg:last-child]:opacity-0 hover:[&>svg:last-child]:opacity-100 disabled:[&>svg:last-child]:hidden"
      >
        <SelectValue>{(current: string) => render(current)}</SelectValue>
      </SelectTrigger>
      {/* As wide as its longest choice (a criterion can be long), not as its field. */}
      <SelectContent
        align="start"
        alignItemWithTrigger={false}
        className="w-auto max-w-[min(340px,var(--available-width))] min-w-(--anchor-width)"
      >
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function CheckDot({ done }: { done: boolean }) {
  return done ? (
    <span className="flex size-[18px] flex-none items-center justify-center rounded-full bg-success text-background">
      <Check aria-hidden className="size-3" strokeWidth={3} />
    </span>
  ) : (
    <span className="size-[18px] flex-none rounded-full border-[1.5px] border-subtle" />
  )
}

function TitleField({
  value,
  disabled,
  onSave,
}: {
  value: string
  disabled: boolean
  onSave: (title: string) => void
}) {
  const [draft, setDraft] = useState(value)
  const save = () => {
    const title = draft.trim()
    if (!title) setDraft(value)
    else if (title !== value) onSave(title)
  }
  return (
    <h2 id="task-detail-title" className="text-xl leading-[1.3] font-semibold tracking-[-0.01em]">
      {disabled ? (
        value
      ) : (
        <textarea
          value={draft}
          rows={1}
          maxLength={TASK_TITLE_MAX}
          aria-label="Titre"
          onChange={(event) => setDraft(event.target.value.replace(/\n/g, ''))}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              event.currentTarget.blur()
            } else if (event.key === 'Escape') {
              event.stopPropagation()
              setDraft(value)
              requestAnimationFrame(() => event.currentTarget?.blur())
            }
          }}
          className="field-sizing-content -mx-1.5 w-[calc(100%+12px)] resize-none rounded-md bg-transparent px-1.5 outline-none hover:bg-foreground/4 focus-visible:bg-input/30 focus-visible:ring-[3px] focus-visible:ring-ring/50"
        />
      )}
    </h2>
  )
}

function DescriptionField({
  value,
  disabled,
  onSave,
}: {
  value: string
  disabled: boolean
  onSave: (description: string) => void
}) {
  const [draft, setDraft] = useState(value)
  if (disabled) {
    return value ? (
      <p className="text-sm leading-[1.55] whitespace-pre-line text-foreground-2">{value}</p>
    ) : null
  }
  return (
    <textarea
      value={draft}
      maxLength={TASK_DESCRIPTION_MAX}
      aria-label="Description"
      placeholder="Ajouter une description…"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => draft.trim() !== value && onSave(draft.trim())}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          event.currentTarget.blur()
        }
      }}
      className="field-sizing-content -mx-1.5 min-h-[44px] w-[calc(100%+12px)] resize-none rounded-md bg-transparent px-1.5 py-1 text-sm leading-[1.55] text-foreground-2 outline-none placeholder:text-subtle hover:bg-foreground/4 focus-visible:bg-input/30 focus-visible:ring-[3px] focus-visible:ring-ring/50"
    />
  )
}

/** The task's labels, and a list to add one: an existing label, or a new one typed in. */
function LabelsField({
  value,
  known,
  disabled,
  onChange,
}: {
  value: string[]
  known: string[]
  disabled: boolean
  onChange: (labels: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const typed = query.trim()
  const matching = known.filter((label) =>
    label.toLocaleLowerCase('fr').includes(typed.toLocaleLowerCase('fr')),
  )
  const isNew =
    typed && !known.some((l) => l.toLocaleLowerCase('fr') === typed.toLocaleLowerCase('fr'))
  const toggle = (label: string) =>
    onChange(value.includes(label) ? value.filter((l) => l !== label) : [...value, label])

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5 px-2 py-1">
      {value.map((label) => (
        <span
          key={label}
          className={cn(
            'inline-flex h-5 items-center gap-1 rounded-md px-[7px] text-[11px] font-medium',
            labelTint(label),
          )}
        >
          {label}
          {disabled ? null : (
            <button
              type="button"
              aria-label={`Retirer l’étiquette ${label}`}
              onClick={() => toggle(label)}
              className="-mr-1 rounded opacity-60 outline-none hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <X aria-hidden className="size-3" />
            </button>
          )}
        </span>
      ))}
      {value.length === 0 && disabled ? (
        <span className="text-muted-foreground">Aucune</span>
      ) : null}
      {disabled || value.length >= MAX_TASK_LABELS ? null : (
        <Popover
          open={open}
          onOpenChange={(next) => {
            setOpen(next)
            if (!next) setQuery('')
          }}
        >
          <PopoverTrigger
            render={
              <Button
                variant="ghost"
                size="xs"
                className="h-5 px-1.5 text-[11px] text-muted-foreground"
              />
            }
          >
            <Plus aria-hidden />
            {value.length === 0 ? (
              'Ajouter'
            ) : (
              <span className="sr-only">Ajouter une étiquette</span>
            )}
          </PopoverTrigger>
          <PopoverContent align="start" className="w-60 gap-1 p-1.5">
            <input
              value={query}
              maxLength={TASK_LABEL_MAX}
              autoFocus
              aria-label="Chercher ou créer une étiquette"
              placeholder="Étiquette…"
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || !typed) return
                event.preventDefault()
                const existing = known.find(
                  (l) => l.toLocaleLowerCase('fr') === typed.toLocaleLowerCase('fr'),
                )
                const label = existing ?? typed
                if (!value.includes(label)) onChange([...value, label])
                setQuery('')
              }}
              className="h-8 rounded-md bg-transparent px-2 text-sm outline-none placeholder:text-subtle"
            />
            <ul className="flex max-h-56 flex-col overflow-y-auto">
              {matching.map((label) => (
                <li key={label}>
                  <button
                    type="button"
                    onClick={() => toggle(label)}
                    aria-pressed={value.includes(label)}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent"
                  >
                    <span
                      className={cn(
                        'inline-flex h-5 items-center rounded-md px-[7px] text-[11px] font-medium',
                        labelTint(label),
                      )}
                    >
                      {label}
                    </span>
                    {value.includes(label) ? (
                      <Check aria-hidden className="ml-auto size-4" />
                    ) : null}
                  </button>
                </li>
              ))}
              {isNew ? (
                <li className="px-2 py-1.5 text-[13px] text-muted-foreground">
                  Entrée pour créer « {typed} »
                </li>
              ) : null}
            </ul>
          </PopoverContent>
        </Popover>
      )}
    </div>
  )
}

function Checklist({
  task,
  base,
  canEdit,
  projectId,
}: {
  task: Detail
  base: string
  canEdit: boolean
  projectId: string
}) {
  const change = useTaskChange(projectId)
  const [label, setLabel] = useState('')
  const items = task.checklist
  const done = items.filter((item) => item.done).length
  const counts = (list: Detail['checklist']) => ({
    total: list.length,
    done: list.filter((item) => item.done).length,
  })

  function update(next: Detail['checklist'], request: () => Promise<unknown>) {
    change.mutate({
      board: (list) => list.map((t) => (t.id === task.id ? { ...t, checklist: counts(next) } : t)),
      detail: { taskId: task.id, apply: (t) => ({ ...t, checklist: next }) },
      request,
    })
  }

  function add() {
    const text = label.trim()
    if (!text) return
    setLabel('')
    const item = { id: `pending-${Date.now()}`, label: text, done: false, position: items.length }
    update([...items, item], () =>
      api(`${base}/checklist`, { method: 'POST', body: { label: text } }),
    )
  }

  if (!canEdit && items.length === 0) return null
  return (
    <section aria-labelledby="task-checklist" className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between">
        <h3 id="task-checklist" className="text-sm font-semibold">
          Sous-tâches
        </h3>
        {items.length > 0 ? (
          <span className="num text-xs text-muted-foreground">
            {done} sur {items.length}
          </span>
        ) : null}
      </div>
      <ul className="flex flex-col">
        {items.map((item) => (
          <li key={item.id} className="group/item flex min-h-8 items-center gap-2.5 text-sm">
            {/* A real box to tick: an empty circle did not say it could be checked. */}
            <Checkbox
              id={`subtask-${item.id}`}
              checked={item.done}
              disabled={!canEdit || item.id.startsWith('pending-')}
              onCheckedChange={() =>
                update(
                  items.map((i) => (i.id === item.id ? { ...i, done: !i.done } : i)),
                  () =>
                    api(`${base}/checklist/${item.id}`, {
                      method: 'PATCH',
                      body: { done: !item.done },
                    }),
                )
              }
              className="size-[18px] rounded-[5px] border-subtle disabled:opacity-100 data-checked:border-success data-checked:bg-success data-checked:text-background dark:data-checked:bg-success"
            />
            <label
              htmlFor={`subtask-${item.id}`}
              className={cn(
                'min-w-0 flex-1 cursor-pointer',
                !canEdit && 'cursor-default',
                item.done && 'text-muted-foreground line-through',
              )}
            >
              {item.label}
            </label>
            {canEdit && !item.id.startsWith('pending-') ? (
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Supprimer la sous-tâche ${item.label}`}
                className="opacity-0 group-hover/item:opacity-100 focus-visible:opacity-100"
                onClick={() =>
                  update(
                    items.filter((i) => i.id !== item.id),
                    () => api(`${base}/checklist/${item.id}`, { method: 'DELETE' }),
                  )
                }
              >
                <X aria-hidden />
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {canEdit && items.length < 50 ? (
        <div className="flex min-h-8 items-center gap-2.5 text-sm">
          <Plus aria-hidden className="size-[18px] flex-none text-subtle" />
          <input
            value={label}
            maxLength={CHECKLIST_LABEL_MAX}
            aria-label="Ajouter une sous-tâche"
            placeholder="Ajouter une sous-tâche"
            onChange={(event) => setLabel(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                add()
              } else if (event.key === 'Escape') {
                event.stopPropagation()
                setLabel('')
                event.currentTarget.blur()
              }
            }}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-subtle"
          />
        </div>
      ) : null}
    </section>
  )
}

/** What the task waits on (editable) and what waits on it. */
function Dependencies({
  task,
  tasks,
  base,
  canEdit,
  projectId,
}: {
  task: Detail
  tasks: TaskSummary[]
  base: string
  canEdit: boolean
  projectId: string
}) {
  const change = useTaskChange(projectId)
  const [adding, setAdding] = useState(false)
  const [query, setQuery] = useState('')
  const candidates = tasks.filter(
    (t) =>
      t.id !== task.id &&
      !t.id.startsWith('pending-') &&
      !task.blockedBy.some((b) => b.id === t.id),
  )
  const needle = query.trim().toLocaleLowerCase('fr')
  const matching = candidates.filter((t) =>
    `${t.key} ${t.title}`.toLocaleLowerCase('fr').includes(needle),
  )

  function set(next: Detail['blockedBy']) {
    const ids = next.map((t) => t.id)
    const open = new Set(tasks.filter((t) => t.status !== 'done').map((t) => t.id))
    change.mutate({
      board: (list) =>
        list.map((t) =>
          t.id === task.id ? { ...t, blockedBy: ids, blocked: ids.some((id) => open.has(id)) } : t,
        ),
      detail: { taskId: task.id, apply: (t) => ({ ...t, blockedBy: next }) },
      request: () => api(`${base}/blockers`, { method: 'PUT', body: { taskIds: ids } }),
    })
  }

  if (!canEdit && task.blockedBy.length === 0 && task.blocking.length === 0) return null
  return (
    <section aria-labelledby="task-dependencies" className="flex flex-col gap-1">
      <h3 id="task-dependencies" className="text-sm font-semibold">
        Dépendances
      </h3>
      {task.blockedBy.length > 0 || canEdit ? (
        <p className="pt-1 text-xs text-muted-foreground">Attend</p>
      ) : null}
      <ul className="flex flex-col">
        {task.blockedBy.map((blocker) => (
          <LinkedRow
            key={blocker.id}
            task={blocker}
            onRemove={
              canEdit ? () => set(task.blockedBy.filter((b) => b.id !== blocker.id)) : undefined
            }
          />
        ))}
      </ul>
      {canEdit && candidates.length > 0 ? (
        <Popover
          open={adding}
          onOpenChange={(open) => {
            setAdding(open)
            if (!open) setQuery('')
          }}
        >
          <PopoverTrigger
            render={
              <button
                type="button"
                className="flex min-h-8 items-center gap-2.5 self-start rounded-md text-sm text-subtle outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 data-popup-open:text-foreground"
              />
            }
          >
            <Plus aria-hidden className="size-[18px]" />
            Attendre une autre tâche
          </PopoverTrigger>
          <PopoverContent
            align="start"
            className="w-[min(340px,var(--available-width))] gap-1 p-1.5"
          >
            <input
              value={query}
              autoFocus
              aria-label="Chercher une tâche"
              placeholder="Numéro ou titre…"
              onChange={(event) => setQuery(event.target.value)}
              className="h-8 rounded-md bg-transparent px-2 text-sm outline-none placeholder:text-subtle"
            />
            <ul className="flex max-h-64 flex-col overflow-y-auto">
              {matching.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setAdding(false)
                      setQuery('')
                      set([
                        ...task.blockedBy,
                        {
                          id: t.id,
                          key: t.key,
                          number: t.number,
                          title: t.title,
                          status: t.status,
                        },
                      ])
                    }}
                    className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent"
                  >
                    <StatusMark status={t.status} className="mt-[3px]" />
                    <span className="num flex-none text-[13px] text-subtle">{t.key}</span>
                    <span className="min-w-0">{t.title}</span>
                  </button>
                </li>
              ))}
              {matching.length === 0 ? (
                <li className="px-2 py-1.5 text-[13px] text-muted-foreground">
                  Aucune tâche trouvée
                </li>
              ) : null}
            </ul>
          </PopoverContent>
        </Popover>
      ) : null}
      {task.blocking.length > 0 ? (
        <>
          <p className="pt-2 text-xs text-muted-foreground">Bloque</p>
          <ul className="flex flex-col">
            {task.blocking.map((blocked) => (
              <LinkedRow key={blocked.id} task={blocked} />
            ))}
          </ul>
        </>
      ) : null}
    </section>
  )
}

function LinkedRow({
  task,
  onRemove,
}: {
  task: Detail['blockedBy'][number]
  onRemove?: () => void
}) {
  return (
    <li className="group/item flex min-h-8 items-center gap-2.5 text-sm">
      <StatusMark status={task.status} className="size-4" />
      <span className="num text-[13px] text-subtle">{task.key}</span>
      <span
        className={cn('min-w-0 flex-1 truncate', task.status === 'done' && 'text-muted-foreground')}
      >
        {task.title}
      </span>
      {onRemove ? (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Ne plus attendre ${task.key}`}
          className="opacity-0 group-hover/item:opacity-100 focus-visible:opacity-100"
          onClick={onRemove}
        >
          <X aria-hidden />
        </Button>
      ) : null}
    </li>
  )
}

/** "Léa Martin a déplacé la tâche en En cours." */
function eventText(event: TaskEvent, project: Project) {
  const actor = event.actorName ?? 'Quelqu’un'
  const to = event.data.to
  const name = (id: unknown) =>
    project.members.find((m) => m.userId === id)?.name ?? 'un ancien membre'
  switch (event.kind) {
    case 'created':
      return `${actor} a créé la tâche`
    case 'status':
      return `${actor} a déplacé la tâche en ${TASK_STATUS_LABELS[to as TaskStatus] ?? to}`
    case 'assignee':
      return to
        ? to === event.actorId
          ? `${actor} a pris la tâche`
          : `${actor} a confié la tâche à ${name(to)}`
        : `${actor} a retiré le responsable`
    case 'phase': {
      const phase = project.phases.find((p) => p.id === to)
      return phase
        ? `${actor} a déplacé la tâche dans ${phase.name}`
        : `${actor} a sorti la tâche des étapes`
    }
    case 'due_date':
      return typeof to === 'string'
        ? `${actor} a fixé l’échéance au ${formatDay(to)}`
        : `${actor} a retiré l’échéance`
    case 'priority':
      return `${actor} a passé la priorité à ${TASK_PRIORITY_LABELS[to as TaskPriority]?.toLowerCase() ?? to}`
    case 'title':
      return `${actor} a renommé la tâche`
    case 'criterion': {
      const criterion = project.phases.flatMap((p) => p.criteria).find((c) => c.id === to)
      return criterion
        ? `${actor} a lié la tâche au critère « ${criterion.label} »`
        : `${actor} a retiré le critère lié`
    }
    default:
      return `${actor} a modifié la tâche`
  }
}

/** Changes and comments, oldest first: what happened to the task. */
function Activity({
  task,
  project,
  meId,
  base,
  canComment,
}: {
  task: Detail
  project: Project
  meId: string
  base: string
  canComment: boolean
}) {
  type Item =
    | { type: 'event'; at: string; event: TaskEvent }
    | { type: 'comment'; at: string; comment: TaskComment }
  const items: Item[] = [
    ...task.events.map((event) => ({ type: 'event' as const, at: event.createdAt, event })),
    ...task.comments.map((comment) => ({
      type: 'comment' as const,
      at: comment.createdAt,
      comment,
    })),
  ].sort((a, b) => a.at.localeCompare(b.at))

  return (
    <section aria-labelledby="task-activity" className="flex flex-col gap-3.5">
      <h3 id="task-activity" className="text-sm font-semibold">
        Activité
      </h3>
      <ol className="flex flex-col gap-3.5">
        {items.map((item) =>
          item.type === 'event' ? (
            <li
              key={item.event.id}
              className="flex items-baseline gap-2 text-xs text-muted-foreground"
            >
              <span
                aria-hidden
                className="size-1.5 flex-none translate-y-[-1px] rounded-full bg-subtle"
              />
              <span>
                {eventText(item.event, project)} · {whenLabel(item.event.createdAt)}
              </span>
            </li>
          ) : (
            <Comment
              key={item.comment.id}
              comment={item.comment}
              mine={item.comment.authorId === meId}
              canEdit={canComment}
              base={base}
              taskId={task.id}
              projectId={project.id}
            />
          ),
        )}
      </ol>
    </section>
  )
}

function Comment({
  comment,
  mine,
  canEdit,
  base,
  taskId,
  projectId,
}: {
  comment: TaskComment
  mine: boolean
  canEdit: boolean
  base: string
  taskId: string
  projectId: string
}) {
  const change = useTaskChange(projectId)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(comment.body)
  const pending = comment.id.startsWith('pending-')
  const name = comment.authorName ?? 'Ancien membre'

  function save() {
    const body = draft.trim()
    setEditing(false)
    if (!body || body === comment.body) return setDraft(comment.body)
    change.mutate({
      detail: {
        taskId,
        apply: (t) => ({
          ...t,
          comments: t.comments.map((c) =>
            c.id === comment.id ? { ...c, body, editedAt: new Date().toISOString() } : c,
          ),
        }),
      },
      request: () => api(`${base}/comments/${comment.id}`, { method: 'PATCH', body: { body } }),
    })
  }

  function remove() {
    change.mutate({
      board: (list) =>
        list.map((t) => (t.id === taskId ? { ...t, comments: Math.max(0, t.comments - 1) } : t)),
      detail: {
        taskId,
        apply: (t) => ({ ...t, comments: t.comments.filter((c) => c.id !== comment.id) }),
      },
      request: () => api(`${base}/comments/${comment.id}`, { method: 'DELETE' }),
    })
  }

  return (
    <li className="group/comment flex gap-2.5" aria-busy={pending || undefined}>
      <UserAvatar name={name} image={comment.authorImage} size="sm" className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1 text-[13px]">
          <b className="font-semibold">{name}</b>
          <span className="text-muted-foreground">
            · {pending ? 'envoi…' : whenLabel(comment.createdAt)}
            {comment.editedAt ? ' · modifié' : ''}
          </span>
          {mine && canEdit && !pending && !editing ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Actions du commentaire"
                    className="ml-auto opacity-0 group-hover/comment:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100"
                  />
                }
              >
                <MoreHorizontal aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-40">
                <DropdownMenuItem onClick={() => setEditing(true)}>Modifier</DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onClick={remove}>
                  Supprimer
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
        {editing ? (
          <div className="mt-1.5 flex flex-col gap-2">
            <Textarea
              value={draft}
              autoFocus
              maxLength={COMMENT_BODY_MAX}
              aria-label="Modifier le commentaire"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) save()
                else if (event.key === 'Escape') {
                  event.stopPropagation()
                  setEditing(false)
                  setDraft(comment.body)
                }
              }}
            />
            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditing(false)
                  setDraft(comment.body)
                }}
              >
                Annuler
              </Button>
              <Button size="sm" onClick={save}>
                Enregistrer
              </Button>
            </div>
          </div>
        ) : (
          <p className="mt-1 text-sm whitespace-pre-line text-foreground-2">{comment.body}</p>
        )}
      </div>
    </li>
  )
}

/** "Commenter" at the bottom of the panel: Ctrl Entrée sends. */
function CommentComposer({
  projectId,
  taskId,
  base,
  me,
}: {
  projectId: string
  taskId: string
  base: string
  me?: { name: string; image: string | null }
}) {
  const change = useTaskChange(projectId)
  const [body, setBody] = useState('')
  const id = useId()

  function send() {
    const text = body.trim()
    if (!text) return
    setBody('')
    const pending: TaskComment = {
      id: `pending-${Date.now()}`,
      authorId: null,
      authorName: me?.name ?? null,
      authorImage: me?.image ?? null,
      body: text,
      createdAt: new Date().toISOString(),
      editedAt: null,
    }
    change.mutate({
      board: (list) => list.map((t) => (t.id === taskId ? { ...t, comments: t.comments + 1 } : t)),
      detail: { taskId, apply: (t) => ({ ...t, comments: [...t.comments, pending] }) },
      request: () => api(`${base}/comments`, { method: 'POST', body: { body: text } }),
    })
  }

  return (
    <div className="flex flex-none items-start gap-2.5 border-t px-5 py-3.5">
      {me ? <UserAvatar name={me.name} image={me.image} size="sm" className="mt-2" /> : null}
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="sr-only">
          Commenter
        </label>
        <Textarea
          id={id}
          value={body}
          rows={1}
          maxLength={COMMENT_BODY_MAX}
          placeholder="Commenter"
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
              event.preventDefault()
              send()
            } else if (event.key === 'Escape') {
              event.stopPropagation()
              event.currentTarget.blur()
            }
          }}
          className="max-h-40 min-h-[38px]"
        />
        {body.trim() ? (
          <div className="mt-2 flex items-center justify-end gap-2">
            <span className="text-xs text-muted-foreground">
              <Kbd>Ctrl Entrée</Kbd>
            </span>
            <Button size="sm" onClick={send}>
              Envoyer
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  )
}
