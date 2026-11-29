import { TASK_STATUSES, type TaskStatus } from '@repo/core'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@repo/ui/components/context-menu'
import type { ReactElement } from 'react'
import type { Project } from '#lib/projects'
import { isPendingTask, TASK_STATUS_LABELS, type TaskSummary } from '#lib/tasks'
import { StatusMark } from './status-mark'

const NOBODY = '__nobody'

/** What a task's menu can do; the page that shows the tasks provides it. */
export interface TaskMenuActions {
  /** Changes the task (status, assignee, deletion): the team, on an open project. */
  canEdit: boolean
  meId: string
  open: (task: TaskSummary) => void
  expand: (task: TaskSummary) => void
  copyLink: (task: TaskSummary) => void
  setStatus: (task: TaskSummary, status: TaskStatus) => void
  assign: (task: TaskSummary, userId: string | null) => void
  remove: (task: TaskSummary) => void
}

/**
 * A card's or a row's menu, on right click or the context menu key: open it,
 * enlarge it, copy its link, move it, give it to someone, delete it.
 */
export function TaskContextMenu({
  task,
  project,
  actions,
  children,
}: {
  task: TaskSummary
  project: Project
  actions: TaskMenuActions
  /** The card or row the menu belongs to. */
  children: ReactElement
}) {
  // Not saved yet: nothing to act on.
  if (isPendingTask(task)) return children
  const members = [...project.members].sort((a, b) =>
    a.userId === actions.meId ? -1 : b.userId === actions.meId ? 1 : 0,
  )
  return (
    <ContextMenu>
      <ContextMenuTrigger render={children} />
      <ContextMenuContent className="w-56">
        <ContextMenuGroup>
          <ContextMenuItem onClick={() => actions.open(task)}>
            Ouvrir
            <ContextMenuShortcut>Espace</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem onClick={() => actions.expand(task)}>Ouvrir en grand</ContextMenuItem>
          <ContextMenuItem onClick={() => actions.copyLink(task)}>Copier le lien</ContextMenuItem>
        </ContextMenuGroup>
        {actions.canEdit ? (
          <>
            <ContextMenuSeparator />
            <ContextMenuGroup>
              <ContextMenuSub>
                <ContextMenuSubTrigger>Statut</ContextMenuSubTrigger>
                <ContextMenuSubContent className="w-44">
                  <ContextMenuRadioGroup
                    value={task.status}
                    onValueChange={(status) =>
                      status !== task.status && actions.setStatus(task, status as TaskStatus)
                    }
                  >
                    {TASK_STATUSES.map((status) => (
                      <ContextMenuRadioItem key={status} value={status} closeOnClick>
                        <StatusMark status={status} />
                        {TASK_STATUS_LABELS[status]}
                      </ContextMenuRadioItem>
                    ))}
                  </ContextMenuRadioGroup>
                </ContextMenuSubContent>
              </ContextMenuSub>
              <ContextMenuSub>
                <ContextMenuSubTrigger>Responsable</ContextMenuSubTrigger>
                <ContextMenuSubContent className="w-52">
                  <ContextMenuRadioGroup
                    value={task.assigneeId ?? NOBODY}
                    onValueChange={(value) => {
                      const userId = value === NOBODY ? null : (value as string)
                      if (userId !== task.assigneeId) actions.assign(task, userId)
                    }}
                  >
                    {members.map((member) => (
                      <ContextMenuRadioItem key={member.userId} value={member.userId} closeOnClick>
                        {member.userId === actions.meId ? `${member.name} (moi)` : member.name}
                      </ContextMenuRadioItem>
                    ))}
                    <ContextMenuRadioItem value={NOBODY} closeOnClick>
                      Personne
                    </ContextMenuRadioItem>
                  </ContextMenuRadioGroup>
                </ContextMenuSubContent>
              </ContextMenuSub>
            </ContextMenuGroup>
            <ContextMenuSeparator />
            <ContextMenuItem variant="destructive" onClick={() => actions.remove(task)}>
              Supprimer la tâche
            </ContextMenuItem>
          </>
        ) : null}
      </ContextMenuContent>
    </ContextMenu>
  )
}
