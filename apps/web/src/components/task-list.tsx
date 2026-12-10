import { TASK_STATUSES, type TaskStatus } from '@repo/core'
import { cn } from '@repo/ui/lib/utils'
import {
  Ban,
  CalendarDays,
  ChevronRight,
  Flag,
  ListChecks,
  MessageSquare,
  Plus,
} from 'lucide-react'
import { useState } from 'react'
import { UserAvatar } from '#components/user-avatar'
import { phaseColor, type Project } from '#lib/projects'
import {
  dueLabel,
  isPendingTask,
  labelTint,
  PRIORITY_FLAG,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  type TaskSummary,
} from '#lib/tasks'
import { StatusMark } from './status-mark'
import { NewTaskCard } from './task-board'
import { TaskContextMenu, type TaskMenuActions } from './task-menu'

/**
 * The list view of the tasks (cahier des charges, v0.1 "liste + kanban"): one
 * group per status, a row per task with what the card shows, side by side.
 * Done tasks fold away; the same filters and the same detail panel as the board.
 */
export function TaskList({
  project,
  tasks,
  selectedId,
  canEdit,
  creating,
  showPhase,
  onCreatingChange,
  onCreate,
  onOpen,
  menu,
}: {
  project: Project
  /** The visible tasks (filters applied), in their order. */
  tasks: TaskSummary[]
  selectedId?: string
  canEdit: boolean
  creating: TaskStatus | null
  /** Across phases: each row says its phase. */
  showPhase: boolean
  onCreatingChange: (status: TaskStatus | null) => void
  onCreate: (status: TaskStatus, title: string) => void
  onOpen: (task: TaskSummary) => void
  /** Each row's right-click menu. */
  menu: TaskMenuActions
}) {
  // Done tasks fold away: what is left stays in front.
  const [folded, setFolded] = useState<Set<TaskStatus>>(() => new Set(['done']))
  const toggle = (status: TaskStatus) =>
    setFolded((current) => {
      const next = new Set(current)
      if (next.has(status)) next.delete(status)
      else next.add(status)
      return next
    })

  return (
    // A container: the rows show more as the list widens, panel open or not.
    <div className="@container flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pt-4 pb-6 sm:px-6">
      {TASK_STATUSES.map((status) => {
        const group = tasks.filter((task) => task.status === status)
        const label = TASK_STATUS_LABELS[status]
        const isFolded = folded.has(status) && creating !== status
        const id = `list-${status}`
        return (
          <section
            key={status}
            aria-labelledby={id}
            className="flex-none overflow-hidden rounded-2xl border bg-background/70"
          >
            <div className="flex h-11 items-center gap-2 pr-2 pl-2.5 text-[13px] font-semibold">
              <button
                type="button"
                aria-expanded={!isFolded}
                aria-controls={`${id}-rows`}
                onClick={() => toggle(status)}
                className="flex items-center gap-2 rounded-md px-1 py-1 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <ChevronRight
                  aria-hidden
                  className={cn(
                    'size-3.5 text-muted-foreground transition-transform',
                    !isFolded && 'rotate-90',
                  )}
                />
                <StatusMark status={status} />
                <h2 id={id}>{label}</h2>
              </button>
              <span className="num rounded-full bg-secondary px-1.5 text-[11px] leading-[18px] font-medium text-muted-foreground">
                {group.length}
              </span>
              {canEdit ? (
                <button
                  type="button"
                  aria-label={`Ajouter dans ${label}`}
                  onClick={() => {
                    if (folded.has(status)) toggle(status)
                    onCreatingChange(status)
                  }}
                  className="ml-auto flex rounded-md p-1.5 text-muted-foreground outline-none hover:bg-foreground/6 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  <Plus aria-hidden className="size-[15px]" />
                </button>
              ) : null}
            </div>
            {isFolded ? null : (
              <div id={`${id}-rows`} className="border-t">
                {creating === status ? (
                  <div className="p-2">
                    <NewTaskCard
                      onSubmit={(text) => onCreate(status, text)}
                      onClose={() => onCreatingChange(null)}
                    />
                  </div>
                ) : null}
                {group.length === 0 && creating !== status ? (
                  <p className="px-4 py-3 text-[13px] text-subtle">Aucune tâche</p>
                ) : (
                  <ul aria-label={label}>
                    {group.map((task, index) => (
                      <Row
                        key={task.id}
                        task={task}
                        project={project}
                        showPhase={showPhase}
                        selected={task.id === selectedId}
                        onOpen={() => onOpen(task)}
                        first={index === 0}
                        menu={menu}
                      />
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}

/** A task on one line: number, title and labels; its signs; phase, priority, due date, assignee. */
function Row({
  task,
  project,
  showPhase,
  selected,
  first,
  onOpen,
  menu,
}: {
  task: TaskSummary
  project: Project
  showPhase: boolean
  selected: boolean
  first: boolean
  onOpen: () => void
  menu: TaskMenuActions
}) {
  const assignee = project.members.find((member) => member.userId === task.assigneeId)
  const phase = project.phases.find((p) => p.id === task.phaseId)
  const due = task.dueDate ? dueLabel(task.dueDate, task.status) : null
  const flag = PRIORITY_FLAG[task.priority]
  const pending = isPendingTask(task)
  const done = task.status === 'done'
  return (
    <li className={cn(!first && 'border-t')}>
      <TaskContextMenu task={task} project={project} actions={menu}>
        <button
          type="button"
          onClick={() => !pending && onOpen()}
          aria-current={selected ? 'true' : undefined}
          aria-disabled={pending || undefined}
          aria-label={`${task.key ? `${task.key}, ` : ''}${task.title}`}
          data-task={task.key}
          className={cn(
            'relative flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left text-sm outline-none hover:bg-foreground/[0.03] focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset data-popup-open:bg-foreground/[0.03]',
            selected && 'bg-secondary hover:bg-secondary',
            pending && 'cursor-default opacity-70',
          )}
        >
          <span className="num w-14 flex-none text-xs text-subtle">{task.key || '…'}</span>
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <span className={cn('truncate', done && 'text-muted-foreground line-through')}>
              {task.title}
            </span>
            {task.labels.map((label) => (
              <span
                key={label}
                className={cn(
                  'hidden h-5 flex-none items-center rounded-md px-[7px] text-[11px] font-medium @xl:inline-flex',
                  labelTint(label),
                )}
              >
                {label}
              </span>
            ))}
            {task.blocked ? (
              <span className="inline-flex flex-none items-center gap-1 rounded-md bg-warning/12 px-1.5 text-[11px] leading-5 font-medium text-warning-soft">
                <Ban aria-hidden className="size-3" />
                Bloquée
              </span>
            ) : null}
          </span>
          <span className="hidden flex-none items-center gap-3 text-xs text-muted-foreground @2xl:flex">
            {task.comments > 0 ? (
              <span className="num inline-flex items-center gap-1.5">
                <MessageSquare aria-hidden className="size-3.5" />
                <span className="sr-only">Commentaires :</span>
                {task.comments}
              </span>
            ) : null}
            {task.checklist.total > 0 ? (
              <span
                className={cn(
                  'num inline-flex items-center gap-1.5',
                  task.checklist.done === task.checklist.total && 'text-success-soft',
                )}
              >
                <ListChecks aria-hidden className="size-3.5" />
                <span className="sr-only">Sous-tâches :</span>
                {task.checklist.done}/{task.checklist.total}
              </span>
            ) : null}
          </span>
          {showPhase ? (
            <span className="hidden w-36 flex-none items-center gap-1.5 truncate text-xs text-muted-foreground @3xl:flex">
              {phase ? (
                <>
                  <span
                    aria-hidden
                    className="size-2 flex-none rounded-full"
                    style={{ background: phaseColor(phase.position) }}
                  />
                  <span className="truncate">{phase.name}</span>
                </>
              ) : (
                'Hors étape'
              )}
            </span>
          ) : null}
          <span className="flex w-5 flex-none justify-center">
            {flag ? (
              <span className={cn('inline-flex', flag)}>
                <Flag aria-hidden className="size-3.5" fill="currentColor" fillOpacity={0.25} />
                <span className="sr-only">
                  Priorité {TASK_PRIORITY_LABELS[task.priority].toLowerCase()}
                </span>
              </span>
            ) : null}
          </span>
          <span
            className={cn(
              'num flex w-[92px] flex-none items-center justify-end gap-1.5 text-xs',
              due?.late ? 'text-destructive-soft' : 'text-muted-foreground',
            )}
          >
            {due ? (
              <>
                <CalendarDays aria-hidden className="size-3.5" />
                {due.late ? <span className="sr-only">En retard :</span> : null}
                {due.text}
              </>
            ) : null}
          </span>
          <span className="flex w-6 flex-none justify-end">
            {assignee ? <UserAvatar name={assignee.name} image={assignee.image} size="sm" /> : null}
          </span>
        </button>
      </TaskContextMenu>
    </li>
  )
}
