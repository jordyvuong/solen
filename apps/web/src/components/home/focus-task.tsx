import { buttonVariants } from '@repo/ui/components/button'
import { Card } from '@repo/ui/components/card'
import { cn } from '@repo/ui/lib/utils'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect } from 'react'
import { Shortcut } from '#components/shortcut'
import { dueLabel, taskQuery, type AssignedTask } from '#lib/tasks'

/** Enter opens the task, when no control has the keys. */
function useEnter(handler: () => void) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Enter' || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.defaultPrevented || event.target !== document.body) return
      event.preventDefault()
      handler()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })
}

/** "En retard depuis hier", "En retard depuis le 2 déc.", else the due date. */
function dueText({ text, late }: { text: string; late: boolean }) {
  if (!late) return `Échéance : ${text.toLowerCase()}`
  return `En retard depuis ${text === 'Hier' ? 'hier' : `le ${text}`}`
}

/** The most urgent of the user's tasks, in one band; it is read by opening it. */
export function FocusTask({
  task,
  lateAfter,
}: {
  task: AssignedTask
  /** How many other tasks are late too. */
  lateAfter: number
}) {
  const navigate = useNavigate()
  const { data: detail } = useQuery(taskQuery(task.projectId, task.id))
  const due = task.dueDate ? dueLabel(task.dueDate, task.status) : null
  const target = {
    to: '/projets/$projectId/taches' as const,
    params: { projectId: task.projectId },
    search: { tache: task.key },
  }
  useEnter(() => void navigate(target))

  const items = detail?.checklist ?? []
  const done = items.filter((item) => item.done).length

  return (
    <Card
      role="region"
      aria-label="À faire maintenant"
      className="flex-row flex-wrap items-center gap-x-6 gap-y-3 bg-secondary px-[18px] py-4"
    >
      <div className="min-w-0 flex-[1_1_320px]">
        <p className="num truncate text-xs text-muted-foreground">
          {due ? (
            <span className={cn('font-medium', due.late && 'text-destructive-soft')}>
              {dueText(due)}
              {' · '}
            </span>
          ) : null}
          {task.key} · {task.projectName}
          {due?.late && lateAfter > 0
            ? ` · + ${lateAfter} autre${lateAfter > 1 ? 's' : ''} en retard`
            : ''}
        </p>
        <h2 className="mt-1 line-clamp-2 text-lg leading-6 font-semibold tracking-[-0.02em]">
          {task.title}
        </h2>
      </div>
      {items.length > 0 ? (
        <div className="flex items-center gap-2.5">
          <span className="num text-[13px] whitespace-nowrap text-muted-foreground">
            {done} sur {items.length}
            <span className="sr-only"> sous-tâches faites</span>
          </span>
          <span aria-hidden className="flex w-20 gap-1">
            {items.map((item) => (
              <span
                key={item.id}
                className={cn(
                  'h-1.5 flex-1 rounded-full',
                  item.done ? 'bg-success' : 'bg-foreground/15',
                )}
              />
            ))}
          </span>
        </div>
      ) : null}
      <Link {...target} aria-keyshortcuts="Enter" className={buttonVariants()}>
        Ouvrir la tâche <Shortcut keys={['Enter']} />
      </Link>
    </Card>
  )
}
