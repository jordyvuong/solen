import { TASK_PRIORITIES, type TaskPriority } from './tasks'

/** Tasks listed in the Ctrl K palette before anything is typed, then for a search. */
export const PALETTE_IDLE_TASKS = 5
export const PALETTE_FOUND_TASKS = 8

interface PaletteTask {
  key: string
  status: string
  priority: TaskPriority
  dueDate: string | null
  /** Assigned to whoever opens the palette. */
  mine: boolean
}

/** The most urgent first: priority, then the closest due date, none last. */
function byUrgency(a: PaletteTask, b: PaletteTask) {
  return (
    TASK_PRIORITIES.indexOf(b.priority) - TASK_PRIORITIES.indexOf(a.priority) ||
    (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999')
  )
}

/**
 * What the palette lists of a possibly long list of tasks, so that they never bury
 * the rest of it: with nothing typed, the open ones, one's own first; else the best
 * matches. Urgency orders both, but never puts a task before a better match.
 * `score` returns 0 for a task that does not match.
 */
export function paletteTasks<T extends PaletteTask>(
  tasks: T[],
  search: string,
  score: (task: T, search: string) => number,
): { shown: T[]; hidden: number } {
  const typed = search.trim()
  if (!typed) {
    const shown = tasks
      .filter((task) => task.status !== 'done')
      .sort((a, b) => Number(b.mine) - Number(a.mine) || byUrgency(a, b))
      .slice(0, PALETTE_IDLE_TASKS)
    return { shown, hidden: tasks.length - shown.length }
  }
  const exact = (task: T) => Number(task.key.toLowerCase() === typed.toLowerCase())
  const done = (task: T) => Number(task.status === 'done')
  const found = tasks
    .map((task) => ({ task, score: score(task, typed) }))
    .filter((match) => match.score > 0)
    // The key typed in full first, then the best match, open before done.
    .sort(
      (a, b) =>
        exact(b.task) - exact(a.task) ||
        b.score - a.score ||
        done(a.task) - done(b.task) ||
        byUrgency(a.task, b.task),
    )
  const shown = found.slice(0, PALETTE_FOUND_TASKS).map((match) => match.task)
  return { shown, hidden: found.length - shown.length }
}
