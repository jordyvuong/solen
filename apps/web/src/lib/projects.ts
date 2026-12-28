import {
  isDateRange,
  isProjectCode,
  type CriterionStatus,
  type Decision,
  type GateKind,
  type GateStatus,
  type PhaseStatus,
  type ProjectModule,
  type ProjectRole,
  type ProjectStatus,
} from '@repo/core'
import { queryOptions } from '@tanstack/react-query'
import { api } from './api'
import { authClient } from './auth-client'

// Shapes of /api/projects (apps/api/src/routes/projects.ts).

export interface ProjectSummary {
  id: string
  name: string
  /** Prefix of its task numbers (LYO-1). */
  code: string
  /** Index of its pastel cover (projectCover). */
  cover: number
  client: string | null
  status: ProjectStatus
  startDate: string | null
  endDate: string | null
  updatedAt: string
  myRole: ProjectRole | null
  phases: PhaseProgress
}

/** How many of a project's phases are validated. */
export interface PhaseProgress {
  total: number
  done: number
}

export interface Criterion {
  id: string
  position: number
  label: string
  status: CriterionStatus
  evidenceUrl: string | null
  /** The link's title (read from the page, or typed); null shows its host. */
  evidenceTitle: string | null
  /** Or a file of the project as the proof (null for a guest outside Livrables). */
  evidenceFile: EvidenceFile | null
  waivedReason: string | null
  resolvedBy: string | null
  resolvedAt: string | null
}

export interface EvidenceFile {
  id: string
  name: string
  folderId: string | null
}

/** A criterion's proof: a link, or a file of the project. */
export type Evidence = { url: string; title?: string | null } | { file: EvidenceFile }

export interface Phase {
  id: string
  position: number
  name: string
  ownerId: string | null
  status: PhaseStatus
  startDate: string | null
  endDate: string | null
  startedAt: string | null
  completedAt: string | null
  criteria: Criterion[]
  approverIds: string[]
}

export interface GateValidation {
  approverId: string | null
  approverName: string | null
  decision: Decision
  comment: string | null
  reservations: string[]
  createdAt: string
}

/** A request to pass a gate (ADR 0004), with the decisions taken on it. */
export interface Gate {
  id: string
  kind: GateKind
  phaseId: string | null
  status: GateStatus
  message: string | null
  requestedBy: string | null
  requesterName: string | null
  createdAt: string
  decidedAt: string | null
  validations: GateValidation[]
}

export interface Reservation {
  id: string
  phaseId: string | null
  label: string
  gateId: string | null
  createdAt: string
  liftedAt: string | null
}

export interface ProjectMember {
  userId: string
  role: ProjectRole
  name: string
  email: string
  image: string | null
}

export interface Project extends Omit<ProjectSummary, 'updatedAt' | 'phases'> {
  objective: string | null
  modules: ProjectModule[]
  /** The built-in template it started from (project-templates.ts), if any. */
  template: string | null
  createdAt: string
  createdBy: string | null
  updatedAt: string
  closedAt: string | null
  /** The organization asks the direction to approve each launch. */
  launchApproval: boolean
  phases: Phase[]
  members: ProjectMember[]
  /** Newest first. */
  gates: Gate[]
  reservations: Reservation[]
}

/** All project queries share this prefix: one invalidation refreshes them all (realtime.ts). */
export const PROJECTS_KEY = ['projects'] as const

export const projectsQuery = queryOptions({
  queryKey: PROJECTS_KEY,
  queryFn: async () => (await api<{ projects: ProjectSummary[] }>('/projects')).projects,
})

export const projectQuery = (id: string) =>
  queryOptions({
    queryKey: [...PROJECTS_KEY, id],
    queryFn: () => api<Project>(`/projects/${id}`),
  })

export interface OrganizationMember {
  userId: string
  name: string
  email: string
  image: string | null
}

/** People who can join a project: the organization's members. */
export const organizationMembersQuery = (organizationId: string) =>
  queryOptions({
    queryKey: ['organization', organizationId, 'members'],
    queryFn: async (): Promise<OrganizationMember[]> => {
      const { data, error } = await authClient.organization.listMembers({
        query: { organizationId, limit: 500 },
      })
      if (error) throw error
      return data.members
        .map((member) => ({
          userId: member.userId,
          name: member.user.name,
          email: member.user.email,
          image: member.user.image ?? null,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
    },
  })

export const PROJECT_ROLE_LABELS: Record<ProjectRole, string> = {
  project_manager: 'Chef de projet',
  approver: 'Valideur',
  contributor: 'Contributeur',
  guest: 'Invité',
}

export const PROJECT_ROLE_HINTS: Record<ProjectRole, string> = {
  project_manager: 'Gère les phases, l’équipe et le budget',
  approver: 'Valide les passages d’étape',
  contributor: 'Suit ses tâches, rédige, dépose des fichiers',
  guest: 'Client ou prestataire : consulte et commente',
}

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  draft: 'Brouillon',
  approved: 'Validé',
  in_progress: 'En cours',
  acceptance: 'Recette',
  closed: 'Clôturé',
}

/** Phase colors, by position: the same in the creation screen, the timeline and the calendar. */
const PHASE_COLORS = ['#3B82F6', '#8B5CF6', '#F59E0B', '#22C55E', '#38BDF8', '#F43F5E', '#EAB308']

export function phaseColor(position: number) {
  return PHASE_COLORS[position % PHASE_COLORS.length]
}

/** Pastel covers (DESIGN.md, "Motifs graphiques"); PROJECT_COVER_COUNT in @repo/core. */
const COVERS = [
  'radial-gradient(120% 90% at 10% 20%, #F9A8D4 0%, transparent 55%), radial-gradient(90% 80% at 85% 10%, #FDBA74 0%, transparent 60%), linear-gradient(120deg, #FBCFE8, #BAE6FD 60%, #FED7AA)',
  'radial-gradient(120% 90% at 15% 30%, #A5F3FC 0%, transparent 55%), radial-gradient(90% 80% at 80% 20%, #C4B5FD 0%, transparent 60%), linear-gradient(120deg, #BAE6FD, #DDD6FE 60%, #FBCFE8)',
  'radial-gradient(120% 90% at 10% 20%, #BBF7D0 0%, transparent 55%), radial-gradient(90% 80% at 85% 10%, #FDE68A 0%, transparent 60%), linear-gradient(120deg, #D9F99D, #A7F3D0 60%, #FEF08A)',
  'radial-gradient(120% 90% at 20% 20%, #FECACA 0%, transparent 55%), radial-gradient(90% 80% at 85% 15%, #FDE68A 0%, transparent 60%), linear-gradient(120deg, #FED7AA, #FECDD3 60%, #E9D5FF)',
]

/** The solid colour of each cover, for the project's mark. */
const ACCENTS = ['#F472B6', '#8B9CF9', '#4ADE80', '#FB923C']

export function projectAccent(cover: number) {
  return ACCENTS[cover % ACCENTS.length]!
}

export function projectCover(cover: number) {
  return COVERS[cover % COVERS.length]
}

// Calendar dates ("YYYY-MM-DD") are days, not instants: computed and shown in UTC.

const DAY = 86_400_000
const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`)
const toIso = (date: Date) => date.toISOString().slice(0, 10)

export function addDays(iso: string, days: number) {
  return toIso(new Date(toDate(iso).getTime() + days * DAY))
}

export function daysBetween(start: string, end: string) {
  return Math.round((toDate(end).getTime() - toDate(start).getTime()) / DAY)
}

const dayFormat = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})
const dayYearFormat = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

/** "6 janv.", with the year when asked. */
export function formatDay(iso: string, withYear = false) {
  return (withYear ? dayYearFormat : dayFormat).format(toDate(iso))
}

/** "6 – 17 janv.", "20 janv. – 7 févr.", or one end alone. */
export function formatRange(start: string | null, end: string | null, separator = '–') {
  if (start && end) {
    const sameMonth = start.slice(0, 7) === end.slice(0, 7)
    const first = sameMonth ? String(toDate(start).getUTCDate()) : formatDay(start)
    return start === end ? formatDay(end) : `${first} ${separator} ${formatDay(end)}`
  }
  if (start) return `Dès le ${formatDay(start)}`
  if (end) return `Jusqu’au ${formatDay(end)}`
  return null
}

/** Initials for an avatar: "Léa Martin" → "LM". */
export function initials(name: string) {
  const parts = name.trim().split(/\s+/)
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')).toUpperCase()
}

/** The details typed on the creation screen and the edit panel (components/project-essentials.tsx). */
export interface Essentials {
  name: string
  /** As typed; empty while it follows the name (suggestProjectCode). */
  code: string
  client: string
  startDate: string
  endDate: string
  objective: string
  cover: number
}

/**
 * What is wrong with these details, by field. `code` is the code that will be
 * used (typed, or proposed from the name); `takenCodes`, those of the other projects.
 */
export function essentialsErrors(value: Essentials, code: string, takenCodes: string[]) {
  const errors: Record<string, string> = {}
  if (!value.name.trim()) errors.name = 'Donnez un nom au projet.'
  if (!isProjectCode(code)) {
    errors.code = 'De 2 à 6 lettres ou chiffres, en commençant par une lettre.'
  } else if (takenCodes.includes(code)) {
    errors.code = 'Un autre projet a déjà ce code.'
  }
  if (!isDateRange(value.startDate || null, value.endDate || null)) {
    errors.endDate = 'La fin doit venir après le début.'
  }
  return errors
}

/** Clients offered as you type: those of the organization's projects, and "Interne", once each. */
export function clientSuggestions(projects: { client: string | null }[]) {
  const names = projects.map((project) => project.client?.trim()).filter((c): c is string => !!c)
  return [...new Set([...names, 'Interne'])].sort((a, b) => a.localeCompare(b, 'fr'))
}

/** A project in the trash (GET /api/projects/trash), restorable until `purgeAt`. */
