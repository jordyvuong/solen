import { localDay, taskSchedule } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import { Card } from '@repo/ui/components/card'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@repo/ui/components/empty'
import { cn } from '@repo/ui/lib/utils'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { PersonIcon } from '#components/icons'
import { Section } from '#components/page'
import { TaskRow } from '#components/task-row'
import { useCompleteTask, type AssignedTask } from '#lib/tasks'

/** How many rows a group shows before "N autres". */
const CAPS = { late: 3, today: 5, week: 3, later: 3 }
const GROUPS = [
  { key: 'late', title: 'En retard' },
  { key: 'today', title: 'Aujourd’hui' },
  { key: 'week', title: 'Cette semaine' },
  { key: 'later', title: 'Plus tard' },
] as const
/** Project filters shown; the rest is in "Mes tâches". */
const FILTERS = 4

/** The user's open tasks after the one in focus, grouped by when they are due. */
export function NextTasks({
  tasks,
  open,
  title = 'À faire',
}: {
  tasks: AssignedTask[]
  open: number
  title?: string
}) {
  const complete = useCompleteTask()
  const [projectId, setProjectId] = useState<string>()
  const projects = [...new Map(tasks.map((t) => [t.projectId, t.projectName]))]
  const selected = projects.some(([id]) => id === projectId) ? projectId : undefined
  const schedule = taskSchedule(
    selected ? tasks.filter((task) => task.projectId === selected) : tasks,
    localDay(new Date()),
  )

  return (
    <Section
      title={title}
      aside={
        <Link
          to="/mes-taches"
          className="num text-[13px] text-muted-foreground hover:text-foreground"
        >
          {open} ouverte{open > 1 ? 's' : ''}
        </Link>
      }
    >
      {tasks.length === 0 ? (
        <Card className="flex-1 justify-center">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <PersonIcon />
              </EmptyMedia>
              <EmptyTitle>
                {open > 0 ? 'Rien d’autre à faire' : 'Aucune tâche ouverte à votre nom'}
              </EmptyTitle>
              <EmptyDescription>
                Les tâches qu’on vous confie, dans tous vos projets, apparaîtront ici, la plus
                urgente en premier.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </Card>
      ) : (
        <Card className="flex-1 gap-0 overflow-hidden py-0">
          {projects.length > 1 ? (
            <div
              role="group"
              aria-label="Filtrer par projet"
              className="flex flex-wrap gap-2 border-b px-[18px] py-3"
            >
              {[[undefined, 'Tous les projets'] as const, ...projects.slice(0, FILTERS)].map(
                ([id, name]) => (
                  <Button
                    key={id ?? 'all'}
                    size="sm"
                    variant={selected === id ? 'default' : 'outline'}
                    aria-pressed={selected === id}
                    onClick={() => setProjectId(id)}
                    className="max-w-48 rounded-full"
                  >
                    <span className="truncate">{name}</span>
                  </Button>
                ),
              )}
            </div>
          ) : null}
          {GROUPS.map(({ key, title }) => {
            const group = schedule[key]
            if (group.length === 0) return null
            const hidden = group.length - CAPS[key]
            return (
              <div key={key}>
                <h3
                  className={cn(
                    'px-[18px] pt-2.5 pb-1 text-[11px] font-semibold tracking-[0.06em] uppercase',
                    key === 'late' ? 'text-destructive-soft' : 'text-subtle',
                  )}
                >
                  {title} <span className="num">· {group.length}</span>
                </h3>
                <ul aria-label={title}>
                  {group.slice(0, CAPS[key]).map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      projectId={task.projectId}
                      projectName={task.projectName}
                      canComplete
                      onComplete={() => complete(task)}
                    />
                  ))}
                </ul>
                {hidden > 0 ? (
                  <Link
                    to="/mes-taches"
                    className="block py-2 pr-[18px] pl-12 text-[13px] text-muted-foreground hover:text-foreground"
                  >
                    {hidden} autre{hidden > 1 ? 's' : ''}
                  </Link>
                ) : null}
              </div>
            )
          })}
        </Card>
      )}
    </Section>
  )
}
