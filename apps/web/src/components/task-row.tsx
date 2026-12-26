import type { TaskStatus } from '@repo/core'
import { cn } from '@repo/ui/lib/utils'
import { Link, linkOptions } from '@tanstack/react-router'
import { Check } from 'lucide-react'
import type { ReactNode } from 'react'
import { UserAvatar } from '#components/user-avatar'
import { dueLabel, TASK_STATUS_LABELS } from '#lib/tasks'

const STATUS_PILL: Record<TaskStatus, string> = {
  todo: 'bg-foreground/6 text-muted-foreground',
  in_progress: 'bg-info/14 text-info-soft',
  in_review: 'bg-warning/14 text-warning-soft',
  done: 'bg-success/14 text-success-soft',
}

/**
 * A task in a list ("Tâches de l'étape" on the project page, "Mes tâches"): a circle
 * to finish it, its title (to its board), its project, status, due date and
 * assignee.
 */
export function TaskRow({
  task,
  projectId,
  projectName,
  assignee,
  canComplete,
  onComplete,
  className,
  inPlace,
  selected,
  note,
  dueControl,
}: {
  task: { id: string; key: string; title: string; status: TaskStatus; dueDate: string | null }
  projectId: string
  /** Shown across projects ("Mes tâches"). */
  projectName?: string
  /** The column shows when given; null: nobody. */
  assignee?: { name: string; image: string | null } | null
  canComplete: boolean
  onComplete: () => void
  className?: string
  /** Opens over "Mes tâches" rather than on the project's board. */
  inPlace?: boolean
  selected?: boolean
  /** After the project: what the task waits on, or who waits on it. */
  note?: ReactNode
  /** Replaces the due date with a way to change it. */
  dueControl?: ReactNode
}) {
  const due = task.dueDate ? dueLabel(task.dueDate, task.status) : null
  const done = task.status === 'done'
  return (
    <li
      className={cn(
        'relative flex min-h-12 items-center gap-3 px-[18px] py-2.5 hover:bg-foreground/[0.025]',
        selected && 'bg-info/[0.07] shadow-[inset_2px_0_0_var(--info)] hover:bg-info/[0.07]',
        className,
      )}
    >
      <button
        type="button"
        aria-label={done ? `${task.title} est terminée` : `Terminer ${task.title}`}
        disabled={!canComplete || done}
        onClick={onComplete}
        className={cn(
          'group/done relative z-10 flex size-[18px] flex-none items-center justify-center rounded-full border-[1.5px] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default',
          done
            ? 'border-success bg-success text-background'
            : 'border-subtle text-transparent hover:border-success hover:text-success disabled:hover:border-subtle disabled:hover:text-transparent',
        )}
      >
        <Check aria-hidden className="size-3" strokeWidth={3} />
      </button>
      <span className="min-w-0 flex-1">
        <Link
          {...(inPlace
            ? linkOptions({
                to: '/mes-taches',
                search: (previous: { filtre?: string }) => ({
                  filtre: previous.filtre,
                  tache: task.key,
                  projet: projectId,
                }),
              })
            : linkOptions({
                to: '/projets/$projectId/taches',
                params: { projectId },
                search: { tache: task.key },
              }))}
          aria-current={selected ? 'true' : undefined}
          className={cn(
            'block truncate text-sm outline-none after:absolute after:inset-0 focus-visible:underline',
            done && 'text-muted-foreground line-through',
          )}
        >
          {task.title}
        </Link>
        {projectName ? (
          <span className="num block truncate text-xs text-muted-foreground">
            {projectName} · {task.key}
            {note}
          </span>
        ) : null}
      </span>
      <span
        className={cn(
          'hidden h-[22px] flex-none items-center rounded-full px-2.5 text-xs font-medium sm:inline-flex',
          STATUS_PILL[task.status],
        )}
      >
        {TASK_STATUS_LABELS[task.status]}
      </span>
      {dueControl ?? (
        <span
          className={cn(
            'num w-[78px] flex-none text-right text-[13px]',
            due?.late ? 'text-destructive-soft' : 'text-muted-foreground',
          )}
        >
          {due ? (
            <>
              {due.late ? <span className="sr-only">En retard : </span> : null}
              {due.text}
            </>
          ) : null}
        </span>
      )}
      {assignee !== undefined ? (
        <span className="flex w-6 flex-none justify-end">
          {assignee ? <UserAvatar name={assignee.name} image={assignee.image} size="sm" /> : null}
        </span>
      ) : null}
    </li>
  )
}
