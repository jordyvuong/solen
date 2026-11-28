/**
 * Projects, phases and project teams (see "Utilisateurs et rôles", "Espace projet"
 * and "Cycle de vie d'un projet" in docs/cahier-des-charges.md). Pure functions.
 */
import { canSeeAllProjects, type OrgRole, type ProjectRole } from './roles'

/** Project life cycle: draft → approved → in progress → acceptance → closed. */
export const PROJECT_STATUSES = [
  'draft',
  'approved',
  'in_progress',
  'acceptance',
  'closed',
] as const
export type ProjectStatus = (typeof PROJECT_STATUSES)[number]

/** Optional modules, enabled per project. The core (phases, tasks, files) is always on. */
export const PROJECT_MODULES = ['budget', 'purchases'] as const
export type ProjectModule = (typeof PROJECT_MODULES)[number]

export const PHASE_STATUSES = ['upcoming', 'in_progress', 'in_review', 'done'] as const
export type PhaseStatus = (typeof PHASE_STATUSES)[number]

export const MAX_PHASES = 30
export const PROJECT_NAME_MAX = 120
export const PHASE_NAME_MAX = 80

/** What a user is to a project: their organization role, and their project role if any. */
export interface ProjectAccess {
  orgRole: OrgRole
  projectRole: ProjectRole | null
}

/** Admins and executives see every project; others only the projects they are on. */
export function canViewProject(access: ProjectAccess): boolean {
  return canSeeAllProjects(access.orgRole) || access.projectRole !== null
}

/** Every organization member can start a project (and manages it unless they name someone else). */
export function canCreateProject(_orgRole: OrgRole): boolean {
  return true
}

/**
 * The project manager edits the project: its details, phases and team. An admin
 * can too, so a project never stays stuck when its manager leaves.
 */
export function canEditProject(access: ProjectAccess): boolean {
  return access.projectRole === 'project_manager' || access.orgRole === 'admin'
}

/** A closed project is archived: read-only. */
export function isReadOnly(status: ProjectStatus): boolean {
  return status === 'closed'
}

/** A project always keeps at least one project manager. */
export function hasProjectManager(roles: readonly ProjectRole[]): boolean {
  return roles.includes('project_manager')
}

/** Calendar date "YYYY-MM-DD" (no time zone: a phase ends on a day, wherever you are). */
export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
}

/** A range is valid when both ends are optional and, if both are set, the end is not before the start. */
export function isDateRange(start: string | null | undefined, end: string | null | undefined) {
  if (start && !isIsoDate(start)) return false
  if (end && !isIsoDate(end)) return false
  return !start || !end || start <= end
}

/** A new order of phases must list exactly the current phases, each once. */
export function isReorder(current: readonly string[], next: readonly string[]): boolean {
  if (current.length !== next.length) return false
  const remaining = new Set(current)
  for (const id of next) {
    if (!remaining.delete(id)) return false
  }
  return remaining.size === 0
}
