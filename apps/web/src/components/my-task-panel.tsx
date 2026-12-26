import { canEditTasks, isReadOnly, type OrgRole } from '@repo/core'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@repo/ui/components/sheet'
import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { TaskDetail, TaskWindow } from '#components/task-detail'
import { useMediaQuery } from '#lib/media-query'
import { projectQuery } from '#lib/projects'
import { tasksQuery, useRemoveTask, type AssignedTask } from '#lib/tasks'

/**
 * A task opened from "Mes tâches", without leaving the list: the panel beside it,
 * or the large window. It stays open once finished, when it has left the list.
 */
export function MyTaskPanel({
  projectId,
  taskKey,
  mine,
  me,
  expanded,
  onExpand,
  onOpen,
  onClose,
}: {
  projectId: string
  taskKey: string
  /** My tasks in the order shown, for K and J in the large window. */
  mine: AssignedTask[]
  me: { id: string; role: OrgRole }
  expanded: boolean
  onExpand: (expanded: boolean) => void
  onOpen: (taskKey: string) => void
  onClose: () => void
}) {
  const { data: project } = useQuery(projectQuery(projectId))
  const { data: tasks = [] } = useQuery(tasksQuery(projectId))
  const remove = useRemoveTask(projectId)
  const wide = useMediaQuery('(min-width: 1024px)')
  const task = tasks.find((t) => t.key === taskKey)

  // Space enlarges, Esc closes, unless a field or menu has the keys.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return
      const target = event.target as HTMLElement | null
      if (
        target?.closest(
          'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]',
        )
      ) {
        return
      }
      if (event.key === ' ' && !expanded && !target?.closest('button, a, [role="button"]')) {
        event.preventDefault()
        onExpand(true)
      } else if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  if (!project || !task) return null

  const open = !isReadOnly(project.status)
  const viewProps = {
    project,
    taskId: task.id,
    tasks,
    meId: me.id,
    canEdit: open && canEditTasks({ orgRole: me.role, projectRole: project.myRole }),
    canComment: open,
    onClose,
    onDelete: (deleted: { id: string; key: string; title: string }) => {
      onClose()
      remove(deleted)
    },
  }

  if (expanded) {
    const siblings = mine.flatMap((m) => tasks.filter((t) => t.id === m.id))
    return (
      <TaskWindow
        key={task.id}
        {...viewProps}
        siblings={siblings}
        siblingsLabel="vos tâches du projet"
        onNavigate={(next) => onOpen(next.key)}
        onCollapse={() => onExpand(false)}
      />
    )
  }

  const detail = <TaskDetail key={task.id} {...viewProps} onExpand={() => onExpand(true)} />
  return wide ? (
    <aside
      aria-labelledby="task-detail-title"
      className="flex w-[400px] flex-none flex-col border-l"
    >
      {detail}
    </aside>
  ) : (
    <Sheet open onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="w-full gap-0 p-0 sm:max-w-[420px]"
      >
        <SheetTitle className="sr-only">{task.title}</SheetTitle>
        <SheetDescription className="sr-only">Détail de la tâche</SheetDescription>
        {detail}
      </SheetContent>
    </Sheet>
  )
}
