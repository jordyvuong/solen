// The home page ("Ce qui m'attend"): how urgent a task is, how a project is doing,
// and what the week holds. Days are ISO dates, so no time zone to get wrong.

import { addDays, startOfWeek } from './calendar'
import type { TaskPriority } from './tasks'

export type ProjectHealth = 'at_risk' | 'watch' | 'on_track'

/**
 * At risk: the project or its open phase is past its end date. To watch: a task
 * is late. Else on track.
 */
export function projectHealth(input: {
  today: string
  endDate: string | null
  phaseEndDate: string | null
  lateTasks: number
}): ProjectHealth {
  const past = (date: string | null) => date !== null && date < input.today
  if (past(input.endDate) || past(input.phaseEndDate)) return 'at_risk'
  return input.lateTasks > 0 ? 'watch' : 'on_track'
}

const PRIORITY_ORDER: Record<TaskPriority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
  none: 4,
}

/**
 * Open tasks by when they are due, the most urgent first: the oldest date, then
 * the highest priority. `later`: after this week, or with no date.
 */
export function taskSchedule<T extends { dueDate: string | null; priority: TaskPriority }>(
  tasks: readonly T[],
  today: string,
) {
  const sorted = [...tasks].sort(
    (a, b) =>
      (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') ||
      PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority],
  )
  const sunday = addDays(startOfWeek(today), 6)
  const schedule = { late: [] as T[], today: [] as T[], week: [] as T[], later: [] as T[] }
  for (const task of sorted) {
    const due = task.dueDate
    if (due === null || due > sunday) schedule.later.push(task)
    else if (due < today) schedule.late.push(task)
    else if (due === today) schedule.today.push(task)
    else schedule.week.push(task)
  }
  return schedule
}

/**
 * Monday to Friday of today's week: tasks finished each day, and open ones still
 * due (late ones are counted apart). A weekend day shows only if it holds one.
 */
export function weekLoad(
  today: string,
  completedDays: readonly string[],
  openDueDates: readonly (string | null)[],
) {
  const monday = startOfWeek(today)
  return Array.from({ length: 7 }, (_, index) => {
    const day = addDays(monday, index)
    return {
      day,
      done: completedDays.filter((d) => d === day).length,
      planned: day < today ? 0 : openDueDates.filter((d) => d === day).length,
    }
  }).filter((entry, index) => index < 5 || entry.done + entry.planned > 0)
}
