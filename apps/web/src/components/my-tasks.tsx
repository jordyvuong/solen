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
import { PersonIcon } from '#components/icons'
import { TaskRow } from '#components/task-row'
import { assignedTasksQuery, myTaskGroups, useCompleteTask } from '#lib/tasks'

/** The tasks assigned to the user, across projects ("Mes tâches"). */
export function MyTasks({ selected }: { selected?: string }) {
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
  return (
    <Card className="gap-0 overflow-hidden py-0">
      {myTaskGroups(data.tasks).map((group, position) => (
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
              />
            ))}
          </ul>
        </div>
      ))}
    </Card>
  )
}
