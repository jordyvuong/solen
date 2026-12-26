import {
  RESERVATION_LABEL,
  type ProjectIcon,
  type TaskPriority,
  type TaskStatus,
  localDay,
  taskSchedule,
} from '@repo/core'
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from './api'
import { showUndoToast } from '#components/undo-toast'
import { errorMessage } from './messages'
import { PROJECTS_KEY } from './projects'

// Shapes of /api/projects/:id/tasks (apps/api/src/routes/tasks.ts).

/** A card of the board. */
export interface TaskSummary {
  id: string
  /** "RSW-12". */
  key: string
  number: number
  title: string
  /** Its first 200 characters. */
  description: string | null
  status: TaskStatus
  priority: TaskPriority
  assigneeId: string | null
  dueDate: string | null
  phaseId: string | null
  labels: string[]
  rank: number
  criterionId: string | null
  sourceGateId: string | null
  completedAt: string | null
  createdAt: string
  checklist: { total: number; done: number }
  comments: number
  blockedBy: string[]
  /** Waits on a task still open. */
  blocked: boolean
}

export interface ChecklistItem {
  id: string
  label: string
  done: boolean
  position: number
}

export interface LinkedTask {
  id: string
  key: string
  number: number
  title: string
  status: TaskStatus
}

export interface TaskComment {
  id: string
  authorId: string | null
  authorName: string | null
  authorImage: string | null
  body: string
  /** The names the text mentions with `@`. */
  mentions: string[]
  createdAt: string
  editedAt: string | null
}

export interface TaskEvent {
  id: string
  actorId: string | null
  actorName: string | null
  kind: string
  data: { from?: unknown; to?: unknown }
  createdAt: string
}

/** A task as its detail panel shows it. */
export interface TaskDetail {
  id: string
  key: string
  number: number
  title: string
  description: string | null
  status: TaskStatus
  priority: TaskPriority
  assigneeId: string | null
  dueDate: string | null
  phaseId: string | null
  labels: string[]
  rank: number
  criterionId: string | null
  sourceGateId: string | null
  completedAt: string | null
  createdAt: string
  updatedAt: string
  createdBy: string | null
  checklist: ChecklistItem[]
  blockedBy: LinkedTask[]
  blocking: LinkedTask[]
  comments: TaskComment[]
  /** Oldest first. */
  events: TaskEvent[]
}

/** Under the project's key: a project change (realtime.ts) refreshes its tasks too. */
export const tasksKey = (projectId: string) => [...PROJECTS_KEY, projectId, 'tasks'] as const

export const tasksQuery = (projectId: string) =>
  queryOptions({
    queryKey: tasksKey(projectId),
    queryFn: async () =>
      (await api<{ tasks: TaskSummary[] }>(`/projects/${projectId}/tasks`)).tasks,
  })

export const taskQuery = (projectId: string, taskId: string) =>
  queryOptions({
    queryKey: [...tasksKey(projectId), taskId],
    queryFn: () => api<TaskDetail>(`/projects/${projectId}/tasks/${taskId}`),
  })

/** Copies the link to a task (its board, the task open), and says so. */
export async function copyTaskLink(projectId: string, key: string) {
  const url = `${window.location.origin}/projets/${projectId}/taches?tache=${key}`
  try {
    await navigator.clipboard.writeText(url)
    toast.success('Lien copié')
  } catch {
    toast.error('Le lien n’a pas pu être copié.')
  }
}

/** A task shown before the API answers: no link, no detail until it has its real id. */
export const isPendingTask = (task: { id: string }) => task.id.startsWith('pending-')

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'À faire',
  in_progress: 'En cours',
  in_review: 'En revue',
  done: 'Terminé',
}

/** The flag colour of each priority on cards and rows. */
export const PRIORITY_FLAG: Record<TaskPriority, string | null> = {
  none: null,
  low: 'text-subtle',
  medium: 'text-muted-foreground',
  high: 'text-warning',
  urgent: 'text-destructive',
}

export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  none: 'Aucune',
  low: 'Basse',
  medium: 'Moyenne',
  high: 'Haute',
  urgent: 'Urgente',
}

// Label colours: a few tints, picked from the label's text so a
// label keeps its colour everywhere. Reservations stand out in amber.
const LABEL_TINTS = [
  'bg-violet-500/16 text-violet-300',
  'bg-sky-400/14 text-sky-300',
  'bg-emerald-500/14 text-emerald-300',
  'bg-pink-500/14 text-pink-300',
  'bg-orange-500/14 text-orange-300',
  'bg-teal-400/14 text-teal-300',
] as const

export function labelTint(label: string) {
  if (label === RESERVATION_LABEL) return 'bg-warning/16 text-warning'
  let hash = 0
  for (const char of label.toLowerCase()) hash = (hash * 31 + char.charCodeAt(0)) | 0
  return LABEL_TINTS[Math.abs(hash) % LABEL_TINTS.length]
}

const todayIso = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T12:00:00Z`) / 86_400_000)

const shortDay = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})

/**
 * A due date as a card tells it: "Aujourd'hui", "Demain", "Hier", else "2 déc.".
 * `late`: past, and the task still open.
 */
export function dueLabel(dueDate: string, status: TaskStatus, today = todayIso()) {
  const days = dayNumber(dueDate) - dayNumber(today)
  const text =
    days === 0
      ? 'Aujourd’hui'
      : days === 1
        ? 'Demain'
        : days === -1
          ? 'Hier'
          : shortDay.format(new Date(`${dueDate}T12:00:00Z`))
  return { text, late: days < 0 && status !== 'done', soon: days >= 0 && days <= 1 }
}

const dateTime = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })

/** "à l'instant", "il y a 5 min", "hier", "21 nov.": when something happened. */
export function whenLabel(iso: string, now = Date.now()) {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000)
  if (minutes < 1) return 'à l’instant'
  if (minutes < 60) return `il y a ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `il y a ${hours} h`
  if (hours < 48) return 'hier'
  return dateTime.format(new Date(iso))
}

/** A change to the board: what the screen shows at once, and the request that makes it real. */
export interface TaskChange {
  /** Applied to the board's cards. */
  board?: (tasks: TaskSummary[]) => TaskSummary[]
  /** Applied to the open detail, if it is this task's. */
  detail?: { taskId: string; apply: (task: TaskDetail) => TaskDetail }
  request: () => Promise<unknown>
}

/** My list after a change to a project's board: finished and deleted tasks leave it. */
function followBoard(
  mine: AssignedTask[],
  projectId: string,
  before: TaskSummary[],
  after: TaskSummary[],
) {
  return mine.flatMap((task) => {
    if (task.projectId !== projectId) return [task]
    const next = after.find((t) => t.id === task.id)
    if (!next) return before.some((t) => t.id === task.id) ? [] : [task]
    if (next.status === 'done') return []
    const { title, status, priority, dueDate, phaseId } = next
    return [{ ...task, title, status, priority, dueDate, phaseId }]
  })
}

/**
 * Applies a task change at once (optimistic), sends it, and rolls
 * back with the API's reason if it is refused. Then the project refetches: its
 * tasks, and its criteria a task may have checked.
 */
export function useTaskChange(projectId: string) {
  const queryClient = useQueryClient()
  const boardKey = tasksQuery(projectId).queryKey

  return useMutation({
    mutationFn: (change: TaskChange) => change.request(),
    onMutate: async (change) => {
      const detailKey = change.detail
        ? taskQuery(projectId, change.detail.taskId).queryKey
        : undefined
      await queryClient.cancelQueries({ queryKey: boardKey })
      const board = queryClient.getQueryData(boardKey)
      const detail = detailKey ? queryClient.getQueryData(detailKey) : undefined
      const mineKey = assignedTasksQuery.queryKey
      await queryClient.cancelQueries({ queryKey: mineKey })
      const mine = queryClient.getQueryData(mineKey)
      if (change.board) {
        const apply = change.board
        queryClient.setQueryData(boardKey, (current) => (current ? apply(current) : current))
        // The same change in my own list, which spans projects.
        const after = board && apply(board)
        if (board && after) {
          queryClient.setQueryData(mineKey, (data) =>
            data ? { ...data, tasks: followBoard(data.tasks, projectId, board, after) } : data,
          )
        }
      }
      if (detailKey && change.detail) {
        const apply = change.detail.apply
        queryClient.setQueryData(detailKey, (current) => (current ? apply(current) : current))
      }
      return { board, detail, detailKey, mine }
    },
    onError: (error, _change, context) => {
      if (context?.board) queryClient.setQueryData(boardKey, context.board)
      if (context?.mine) queryClient.setQueryData(assignedTasksQuery.queryKey, context.mine)
      if (context?.detailKey && context.detail) {
        queryClient.setQueryData(context.detailKey, context.detail)
      }
      toast.error(errorMessage(error))
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY, projectId] }),
        queryClient.invalidateQueries({ queryKey: assignedTasksQuery.queryKey }),
      ]),
  })
}

/** One of the caller's open tasks, across projects (/api/projects/assigned-tasks). */
export interface AssignedTask {
  id: string
  key: string
  number: number
  title: string
  status: TaskStatus
  priority: TaskPriority
  dueDate: string | null
  phaseId: string | null
  projectId: string
  projectName: string
  projectCode: string
  projectIcon: ProjectIcon
  canEdit: boolean
  /** The unfinished tasks it waits on; no assignee: nobody, or me. */
  waitsOn: { key: string; title: string; assignee: string | null }[]
  /** The others whose tasks wait on it. */
  awaitedBy: string[]
}

/** The caller's open tasks, the soonest due first, and how many they finished this week. */
export const assignedTasksQuery = queryOptions({
  queryKey: [...PROJECTS_KEY, 'assigned-tasks'],
  queryFn: () => api<{ tasks: AssignedTask[]; doneThisWeek: number }>('/projects/assigned-tasks'),
})

/** The home page's groups, with the tasks that have no date set apart. */
export function myTaskGroups(tasks: AssignedTask[]) {
  const { late, today, week, later } = taskSchedule(tasks, localDay(new Date()))
  return [
    { title: 'En retard', tasks: late },
    { title: 'Aujourd’hui', tasks: today },
    { title: 'Cette semaine', tasks: week },
    { title: 'Plus tard', tasks: later.filter((task) => task.dueDate) },
    { title: 'Sans échéance', tasks: later.filter((task) => !task.dueDate) },
  ].filter((group) => group.tasks.length > 0)
}

/**
 * Finishes a task from a list (project page, "Mes tâches"): at once on screen,
 * with a toast to undo. Its board and the lists refetch after.
 */
export function useCompleteTask() {
  const queryClient = useQueryClient()
  return (task: {
    id: string
    key: string
    title: string
    status: TaskStatus
    projectId: string
  }) => {
    const board = tasksQuery(task.projectId).queryKey
    const mine = assignedTasksQuery.queryKey
    const setStatus = (status: TaskStatus) => {
      queryClient.setQueryData(board, (list) =>
        list?.map((t) => (t.id === task.id ? { ...t, status } : t)),
      )
      queryClient.setQueryData(mine, (data) =>
        data
          ? {
              doneThisWeek: data.doneThisWeek + (status === 'done' ? 1 : -1),
              // Done, it leaves the list; undone, the refetch brings it back in its place.
              tasks: status === 'done' ? data.tasks.filter((t) => t.id !== task.id) : data.tasks,
            }
          : data,
      )
    }
    const send = async (status: TaskStatus) => {
      try {
        await api(`/projects/${task.projectId}/tasks/${task.id}`, {
          method: 'PATCH',
          body: { status },
        })
      } catch (error) {
        toast.error(errorMessage(error))
      } finally {
        await queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY] })
      }
    }
    const previous = task.status
    setStatus('done')
    void send('done')
    showUndoToast({
      title: 'Tâche terminée',
      description: `${task.key} · ${task.title}`,
      onUndo: () => {
        setStatus(previous)
        return send(previous)
      },
    })
  }
}

/** Deletes a task at once, with a toast to undo (DESIGN.md: an action that can be undone asks nothing). */
export function useRemoveTask(projectId: string) {
  const queryClient = useQueryClient()
  const change = useTaskChange(projectId)
  return (task: { id: string; key: string; title: string }) =>
    change.mutate(
      {
        board: (list) => list.filter((t) => t.id !== task.id),
        request: () => api(`/projects/${projectId}/tasks/${task.id}`, { method: 'DELETE' }),
      },
      {
        onSuccess: () =>
          showUndoToast({
            title: 'Tâche supprimée',
            description: `${task.key} · ${task.title}`,
            onUndo: async () => {
              try {
                await api(`/projects/${projectId}/tasks/${task.id}/restore`, { method: 'POST' })
                await queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY] })
              } catch (error) {
                toast.error(errorMessage(error))
              }
            },
          }),
      },
    )
}

/** Puts a task of my list off to another day: at once on screen, with a toast to undo. */
export function useReschedule() {
  const queryClient = useQueryClient()
  return (task: AssignedTask, dueDate: string | null) => {
    const send = async (value: string | null) => {
      const set = <T extends { id: string; dueDate: string | null }>(t: T) =>
        t.id === task.id ? { ...t, dueDate: value } : t
      queryClient.setQueryData(assignedTasksQuery.queryKey, (data) =>
        data ? { ...data, tasks: data.tasks.map(set) } : data,
      )
      queryClient.setQueryData(tasksQuery(task.projectId).queryKey, (list) => list?.map(set))
      try {
        await api(`/projects/${task.projectId}/tasks/${task.id}`, {
          method: 'PATCH',
          body: { dueDate: value },
        })
      } catch (error) {
        toast.error(errorMessage(error))
      } finally {
        await queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY] })
      }
    }
    const previous = task.dueDate
    void send(dueDate)
    showUndoToast({
      title: dueDate ? 'Tâche reportée' : 'Échéance retirée',
      description: `${task.key} · ${task.title}`,
      onUndo: () => send(previous),
    })
  }
}
