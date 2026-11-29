import { Card } from '@repo/ui/components/card'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@repo/ui/components/empty'
import { useQuery } from '@tanstack/react-query'
import { PersonIcon } from '#components/icons'
import { Section } from '#components/page'
import { TaskRow } from '#components/task-row'
import { assignedTasksQuery, dueLabel, useCompleteTask, type AssignedTask } from '#lib/tasks'

/** Late first, then what has a due date (soonest first), then the rest. */
function groups(tasks: AssignedTask[]) {
  const late: AssignedTask[] = []
  const dated: AssignedTask[] = []
  const undated: AssignedTask[] = []
  for (const task of tasks) {
    if (!task.dueDate) undated.push(task)
    else if (dueLabel(task.dueDate, task.status).late) late.push(task)
    else dated.push(task)
  }
  return [
    { title: 'En retard', tasks: late },
    { title: 'À venir', tasks: dated },
    { title: 'Sans échéance', tasks: undated },
  ].filter((group) => group.tasks.length > 0)
}

/** The tasks assigned to the user, across projects ("Mes tâches"). */
export function MyTasks() {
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
  return groups(data.tasks).map((group) => (
    <Section
      key={group.title}
      title={group.title}
      aside={<span className="num text-[13px] text-muted-foreground">{group.tasks.length}</span>}
    >
      <Card className="gap-0 overflow-hidden py-0">
        <ul aria-label={group.title}>
          {group.tasks.map((task, index) => (
            <TaskRow
              key={task.id}
              task={task}
              projectId={task.projectId}
              projectName={task.projectName}
              canComplete
              onComplete={() => complete(task)}
              className={index > 0 ? 'border-t' : undefined}
            />
          ))}
        </ul>
      </Card>
    </Section>
  ))
}
