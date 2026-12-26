import { Card } from '@repo/ui/components/card'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@repo/ui/components/empty'
import { cn } from '@repo/ui/lib/utils'
import { useQuery } from '@tanstack/react-query'
import { DueMenu } from '#components/due-menu'
import { FilterMenu } from '#components/filter-menu'
import { PersonIcon } from '#components/icons'
import { TaskRow } from '#components/task-row'
import { assignedTasksQuery, myTaskGroups, useCompleteTask, type AssignedTask } from '#lib/tasks'

const ALL = 'tous'

/** What holds the task, or who it holds: the reason to start it now or not. */
function DependencyNote({ task }: { task: AssignedTask }) {
  const [first, ...others] = task.waitsOn
  if (first) {
    return (
      <span className="text-warning-soft" title={first.title}>
        {' · '}Attend {first.key}
        {first.assignee ? ` (${first.assignee})` : ''}
        {others.length > 0 ? ` et ${others.length} autre${others.length > 1 ? 's' : ''}` : ''}
      </span>
    )
  }
  const [name, ...more] = task.awaitedBy
  if (!name) return null
  return (
    <span className="text-info-soft">
      {' · '}
      {more.length > 0 ? `${task.awaitedBy.length} personnes attendent` : `${name} attend`} cette
      tâche
    </span>
  )
}

/** The tasks assigned to the user, across projects ("Mes tâches"). */
export function MyTasks({
  selected,
  projectId,
  onProjectChange,
}: {
  selected?: string
  /** The project the list is narrowed to. */
  projectId?: string
  onProjectChange: (projectId?: string) => void
}) {
  const { data } = useQuery(assignedTasksQuery)
  const complete = useCompleteTask()
  if (!data) return null
  if (data.tasks.length === 0) {
    return (
      <Card>
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <PersonIcon />
            </EmptyMedia>
            <EmptyTitle>Aucune tâche ouverte à votre nom</EmptyTitle>
            <EmptyDescription>
              Les tâches qu’on vous confie, dans tous vos projets, apparaîtront ici, la plus urgente
              en premier.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </Card>
    )
  }
  const projects = [...new Map(data.tasks.map((t) => [t.projectId, t.projectName]))].sort((a, b) =>
    a[1].localeCompare(b[1], 'fr'),
  )
  // A project with nothing left to do no longer narrows the list.
  const shown = projects.find(([id]) => id === projectId)
  const tasks = shown ? data.tasks.filter((task) => task.projectId === shown[0]) : data.tasks

  return (
    <div className="flex flex-col gap-3">
      {projects.length > 1 ? (
        <div className="flex">
          <FilterMenu
            label={<span className="max-w-60 truncate">Projet : {shown?.[1] ?? 'tous'}</span>}
            value={shown?.[0] ?? ALL}
            active={Boolean(shown)}
            onValueChange={(id) => onProjectChange(id === ALL ? undefined : id)}
            items={[
              { value: ALL, label: 'Tous les projets' },
              ...projects.map(([value, label]) => ({ value, label })),
            ]}
          />
        </div>
      ) : null}
      <Card className="gap-0 overflow-hidden py-0">
        {myTaskGroups(tasks).map((group, position) => (
          <div key={group.title} className={position > 0 ? 'border-t' : undefined}>
            <h2
              className={cn(
                'px-[18px] pt-3 pb-1 text-[11px] font-semibold tracking-[0.06em] uppercase',
                group.title === 'En retard' ? 'text-destructive-soft' : 'text-subtle',
              )}
            >
              {group.title} <span className="num">· {group.tasks.length}</span>
            </h2>
            <ul aria-label={group.title}>
              {group.tasks.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  projectId={task.projectId}
                  projectName={task.projectName}
                  canComplete
                  onComplete={() => complete(task)}
                  inPlace
                  selected={task.key === selected}
                  note={<DependencyNote task={task} />}
                  dueControl={task.canEdit ? <DueMenu task={task} /> : undefined}
                />
              ))}
            </ul>
          </div>
        ))}
      </Card>
    </div>
  )
}
