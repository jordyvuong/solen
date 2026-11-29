/**
 * Tasks (cahier des charges, "Tâches et validation par étape"; decisions in
 * docs/adr/0005-taches.md). Pure functions.
 */
import type { OrgRole, ProjectRole } from './roles'

/** The board's columns (Tâches mockup), in order. */
export const TASK_STATUSES = ['todo', 'in_progress', 'in_review', 'done'] as const
export type TaskStatus = (typeof TASK_STATUSES)[number]

export const TASK_PRIORITIES = ['none', 'low', 'medium', 'high', 'urgent'] as const
export type TaskPriority = (typeof TASK_PRIORITIES)[number]

export const TASK_TITLE_MAX = 200
export const TASK_DESCRIPTION_MAX = 10_000
export const TASK_LABEL_MAX = 30
export const MAX_TASK_LABELS = 10
export const CHECKLIST_LABEL_MAX = 200
export const MAX_CHECKLIST_ITEMS = 50
export const COMMENT_BODY_MAX = 5_000
export const MAX_BLOCKERS = 20

/** The label given to the tasks born of a validation's reservations. */
export const RESERVATION_LABEL = 'Réserve'

/**
 * The team works on the tasks: project managers, approvers and contributors
 * create, move and edit all of them (like Linear). Guests read and comment; an
 * admin can always step in.
 */
export function canEditTasks(access: { orgRole: OrgRole; projectRole: ProjectRole | null }) {
  return (
    access.orgRole === 'admin' ||
    access.projectRole === 'project_manager' ||
    access.projectRole === 'approver' ||
    access.projectRole === 'contributor'
  )
}

/** "RSW-12": the project's short code and the task's number. */
export function taskKey(projectCode: string, number: number) {
  return `${projectCode}-${number}`
}

/**
 * A rank between two neighbours of a column, for drag and drop without
 * renumbering the others. No neighbour on one side: a step away from the other.
 */
export function rankBetween(before: number | null, after: number | null): number {
  if (before === null && after === null) return 0
  if (before === null) return (after as number) - 1
  if (after === null) return before + 1
  return (before + after) / 2
}

/**
 * Would "task is blocked by blocker" close a loop? `edges` are the existing
 * blocked-by pairs of the project. A task cannot wait on itself, even indirectly.
 */
export function wouldCycle(
  edges: readonly { taskId: string; blockedById: string }[],
  taskId: string,
  blockerId: string,
): boolean {
  if (taskId === blockerId) return true
  // Walk what the blocker waits on: reaching the task means a loop.
  const waitsOn = new Map<string, string[]>()
  for (const edge of edges) {
    waitsOn.set(edge.taskId, [...(waitsOn.get(edge.taskId) ?? []), edge.blockedById])
  }
  const seen = new Set<string>()
  const stack = [blockerId]
  while (stack.length > 0) {
    const current = stack.pop() as string
    if (current === taskId) return true
    if (seen.has(current)) continue
    seen.add(current)
    stack.push(...(waitsOn.get(current) ?? []))
  }
  return false
}

/**
 * A criterion linked to tasks checks itself once they are all done, and
 * unchecks itself if one reopens (only if it was checked this way).
 */
export function criterionFromTasks(statuses: readonly TaskStatus[]): 'checked' | 'unchecked' {
  return statuses.length > 0 && statuses.every((status) => status === 'done')
    ? 'checked'
    : 'unchecked'
}
