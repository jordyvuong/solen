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

/** Shapes a project can take as its icon (Création mockup), in the order they are offered. */
export const PROJECT_ICONS = ['triangle', 'hexagon', 'square', 'circle', 'diamond', 'star'] as const
export type ProjectIcon = (typeof PROJECT_ICONS)[number]

/** Number of pastel covers (DESIGN.md, "Motifs graphiques"); a project stores the index of its own. */
export const PROJECT_COVER_COUNT = 4

/**
 * Short code of a project, the prefix of its task numbers (LYO-1, LYO-2…): 2 to
 * 6 capital letters or digits, starting with a letter. Unique in the organization.
 */
export const PROJECT_CODE_MAX = 6
export const PROJECT_CODE_PATTERN = /^[A-Z][A-Z0-9]{1,5}$/

export function isProjectCode(value: string): boolean {
  return PROJECT_CODE_PATTERN.test(value)
}

/** Small words left out of a code: "Visite de la cave" → VCA, not VDL. */
const MINOR_WORDS = new Set([
  'a',
  'au',
  'aux',
  'd',
  'de',
  'des',
  'du',
  'en',
  'et',
  'l',
  'la',
  'le',
  'les',
  'pour',
  'sur',
  'un',
  'une',
  'the',
  'of',
  'and',
  'for',
])

/**
 * Code proposed from a project name: the initials of its first three words, or
 * the start of a single word ("Refonte du site web" → RSW, "Application" → APP),
 * with a number added when it is already taken (RSW2).
 */
export function suggestProjectCode(name: string, taken: Iterable<string> = []): string {
  const words = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean)
  const significant = words.filter((word) => !MINOR_WORDS.has(word.toLowerCase()))
  const source = significant.length > 0 ? significant : words
  const initials = source
    .slice(0, 3)
    .map((word) => word[0])
    .join('')
  let base = initials.length >= 3 ? initials : (source[0] ?? '').slice(0, 3)
  if (!/^[A-Z]/.test(base)) base = `P${base}`
  if (base.length < 2) base = 'PRJ'
  base = base.slice(0, PROJECT_CODE_MAX)

  const used = new Set(taken)
  if (!used.has(base)) return base
  for (let n = 2; n < 1000; n++) {
    const candidate = `${base.slice(0, PROJECT_CODE_MAX - String(n).length)}${n}`
    if (!used.has(candidate)) return candidate
  }
  return base
}

/** A creation can be undone (the toast after "Créer le projet") for this long, by its author only. */
export const UNDO_CREATION_MS = 10 * 60 * 1000

export function canUndoCreation(
  project: { createdBy: string | null; createdAt: Date },
  userId: string,
  now: Date = new Date(),
): boolean {
  return (
    project.createdBy === userId && now.getTime() - project.createdAt.getTime() <= UNDO_CREATION_MS
  )
}

/**
 * A project put in the trash can be restored for this many days, then it is
 * deleted for good (cahier des charges: "une suppression passe par une corbeille").
 */
export const TRASH_RETENTION_DAYS = 30

const DAY_MS = 86_400_000

/** When a project put in the trash at `deletedAt` is deleted for good. */
export function trashPurgeDate(deletedAt: Date): Date {
  return new Date(deletedAt.getTime() + TRASH_RETENTION_DAYS * DAY_MS)
}

export function isPurgeDue(deletedAt: Date, now: Date = new Date()): boolean {
  return trashPurgeDate(deletedAt).getTime() <= now.getTime()
}
