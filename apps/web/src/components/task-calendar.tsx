import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { CalendarDraft, CalendarView, type CalendarPeriod } from '#components/calendar-view'
import { TaskContextMenu, type TaskMenuActions } from '#components/task-menu'
import { meetingsQuery, useMoveMeeting } from '#lib/meetings'
import { phaseColor, type Project } from '#lib/projects'
import { isPendingTask, type TaskSummary } from '#lib/tasks'

/** The calendar of one project's tasks, with its meetings, phase ends and delivery. */
export function TaskCalendar({
  project,
  tasks,
  selectedId,
  period,
  anchor,
  canEdit,
  shortcuts,
  creating,
  onCreatingChange,
  onCreate,
  onShow,
  onOpen,
  onDue,
  menu,
}: {
  project: Project
  /** The visible tasks (filters applied). */
  tasks: TaskSummary[]
  selectedId?: string
  period: CalendarPeriod
  anchor?: string
  canEdit: boolean
  shortcuts: boolean
  /** A new task is being typed. */
  creating: boolean
  onCreatingChange: (creating: boolean) => void
  onCreate: (title: string, dueDate: string) => void
  onShow: (next: { period?: CalendarPeriod; anchor?: string }) => void
  onOpen: (task: TaskSummary) => void
  onDue: (task: TaskSummary, dueDate: string) => void
  menu: TaskMenuActions
}) {
  // Guests have no meetings.
  const { data: meetingList } = useQuery({
    ...meetingsQuery(project.id),
    enabled: project.myRole !== 'guest',
  })
  const moveMeeting = useMoveMeeting(project.id)
  // The day "+" was pressed on; without one, a new task goes to today if it is in sight.
  const [creatingOn, setCreatingOn] = useState<string | null>(null)
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const undated = tasks.filter((task) => !task.dueDate && task.status !== 'done').length

  const milestones = project.phases.flatMap((phase) =>
    phase.endDate
      ? [
          {
            id: phase.id,
            projectId: project.id,
            day: phase.endDate,
            label: `Fin de ${phase.name}`,
            color: phaseColor(phase.position),
          },
        ]
      : [],
  )
  if (project.endDate) {
    milestones.push({
      id: project.id,
      projectId: project.id,
      day: project.endDate,
      label: 'Livraison',
      color: '#38BDF8',
    })
  }

  return (
    <CalendarView
      tasks={tasks.map((task) => ({
        id: task.id,
        title: task.title,
        status: task.status,
        dueDate: task.dueDate,
        movable: canEdit && !isPendingTask(task),
        selected: task.id === selectedId,
      }))}
      meetings={(meetingList?.meetings ?? []).map((meeting) => ({
        ...meeting,
        projectId: project.id,
        // A meeting that was held keeps its date.
        movable: Boolean(meetingList?.canEdit) && meeting.status !== 'done',
      }))}
      milestones={milestones}
      period={period}
      anchor={anchor}
      shortcuts={shortcuts}
      extra={
        undated > 0 ? (
          <span className="text-xs text-muted-foreground">{undated} sans échéance</span>
        ) : null
      }
      onShow={onShow}
      onAdd={
        canEdit
          ? (day) => {
              setCreatingOn(day)
              onCreatingChange(true)
            }
          : undefined
      }
      draft={
        creating
          ? {
              on: creatingOn,
              render: (day) => (
                <CalendarDraft
                  day={day}
                  onSubmit={(title) => onCreate(title, day)}
                  onClose={() => {
                    setCreatingOn(null)
                    onCreatingChange(false)
                  }}
                />
              ),
            }
          : undefined
      }
      onOpenTask={(id) => {
        const task = byId.get(id)
        if (task) onOpen(task)
      }}
      taskMenu={(id, chip) => {
        const task = byId.get(id)
        return task ? (
          <TaskContextMenu task={task} project={project} actions={menu}>
            <div>{chip}</div>
          </TaskContextMenu>
        ) : (
          chip
        )
      }}
      onDue={(id, dueDate) => {
        const task = byId.get(id)
        if (task) onDue(task, dueDate)
      }}
      onMoveMeeting={({ id }, startsAt, endsAt) => moveMeeting.mutate({ id, startsAt, endsAt })}
    />
  )
}
