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

/**
 * What holds a team back: open tasks past their date, then the others that
 * nobody has. A task is listed once.
 */
export function teamBlockers<
  T extends { status: string; dueDate: string | null; assigneeId: string | null },
>(tasks: readonly T[], today: string) {
  const open = tasks
    .filter((task) => task.status !== 'done')
    .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))
  const isLate = (task: T) => task.dueDate !== null && task.dueDate < today
  return {
    late: open.filter(isLate),
    unassigned: open.filter((task) => task.assigneeId === null && !isLate(task)),
  }
}

/**
 * Each person's week: their late tasks, those still due by Sunday and those they
 * finished since Monday. The most behind first, then the busiest.
 */
export function teamLoad(
  people: readonly string[],
  tasks: readonly {
    assigneeId: string | null
    dueDate: string | null
    /** The day it was finished; null while open. */
    doneOn: string | null
  }[],
  today: string,
) {
  const monday = startOfWeek(today)
  const sunday = addDays(monday, 6)
  return people
    .map((id) => {
      const own = tasks.filter((task) => task.assigneeId === id)
      const open = own.filter((task) => task.doneOn === null && task.dueDate !== null)
      return {
        id,
        late: open.filter((task) => task.dueDate! < today).length,
        due: open.filter((task) => task.dueDate! >= today && task.dueDate! <= sunday).length,
        done: own.filter((task) => task.doneOn !== null && task.doneOn >= monday).length,
      }
    })
    .sort((a, b) => b.late - a.late || b.late + b.due + b.done - (a.late + a.due + a.done))
}

/** How many of these days fall in each of the last `count` months, the oldest first. */
export function monthlyCounts(today: string, days: readonly string[], count = 6) {
  const [year, month] = today.split('-').map(Number) as [number, number]
  return Array.from({ length: count }, (_, index) => {
    const key = new Date(Date.UTC(year, month - count + index, 1)).toISOString().slice(0, 7)
    return { month: key, count: days.filter((day) => day.startsWith(key)).length }
  })
}

/** The dates that fall between today and `horizon` days from now, the soonest first. */
export function upcoming<T extends { date: string | null }>(
  items: readonly T[],
  today: string,
  horizon = 30,
) {
  const last = addDays(today, horizon)
  return items
    .filter((item): item is T & { date: string } => {
      return item.date !== null && item.date >= today && item.date <= last
    })
    .sort((a, b) => a.date.localeCompare(b.date))
}

/** The dates a task is put off to in one click. */
export function postponeDates(today: string) {
  return {
    today,
    tomorrow: addDays(today, 1),
    nextMonday: addDays(startOfWeek(today), 7),
  }
}
