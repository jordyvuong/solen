import {
  canDecide,
  canEditProject,
  canRequestGate,
  canValidateDirectly,
  type Decision,
  type GateKind,
  type GateStatus,
  type OrgRole,
  type ProjectIcon,
} from '@repo/core'
import { queryOptions } from '@tanstack/react-query'
import { api } from './api'
import { formatDay, PROJECTS_KEY, type Gate, type Phase, type Project } from './projects'

// Gates on the client (ADR 0004): which one is open, who decides, how to name it.

/** The project's request awaiting decisions, if any (one at most). */
export function pendingGate(project: Project) {
  return project.gates.find((gate) => gate.status === 'pending')
}

/** The phase the project is working on: in progress or in review. */
export function currentPhase(project: Project): Phase | undefined {
  return project.phases.find(
    (phase) => phase.status === 'in_progress' || phase.status === 'in_review',
  )
}

/** Designated approvers: of the phase, or the project's approvers for the acceptance. */
export function gateApproverIds(project: Project, gate: Pick<Gate, 'kind' | 'phaseId'>) {
  if (gate.kind === 'phase') {
    return project.phases.find((phase) => phase.id === gate.phaseId)?.approverIds ?? []
  }
  if (gate.kind === 'acceptance') {
    return project.members.filter((m) => m.role === 'approver').map((m) => m.userId)
  }
  return []
}

export interface Viewer {
  userId: string
  orgRole: OrgRole
}

/** May this person decide on the gate (and has not yet)? */
export function canDecideOn(viewer: Viewer, project: Project, gate: Gate) {
  if (gate.status !== 'pending') return false
  if (gate.validations.some((v) => v.approverId === viewer.userId)) return false
  return canDecide({
    kind: gate.kind,
    orgRole: viewer.orgRole,
    projectRole: project.myRole,
    userId: viewer.userId,
    approverIds: gateApproverIds(project, gate),
    requestedBy: gate.requestedBy,
  })
}

/** The gate the project would ask for now, if any. */
function nextGate(project: Project): Pick<Gate, 'kind' | 'phaseId'> | null {
  if (project.status === 'draft') return { kind: 'launch', phaseId: null }
  if (project.status === 'acceptance') return { kind: 'acceptance', phaseId: null }
  if (project.status === 'in_progress')
    return { kind: 'phase', phaseId: currentPhase(project)?.id ?? null }
  return null
}

/** May this person ask for the next gate? The team for a phase or the acceptance (ADR 0004). */
export function canRequest(viewer: Viewer, project: Project) {
  const gate = nextGate(project)
  return gate
    ? canRequestGate(gate.kind, { orgRole: viewer.orgRole, projectRole: project.myRole })
    : false
}

/**
 * Does this person validate the next gate directly? No one else would decide on
 * it: no asking oneself for permission, one step, traced as a self-validation.
 */
export function validatesDirectly(viewer: Viewer, project: Project) {
  const gate = nextGate(project)
  if (!gate || gate.kind === 'launch') return false
  return canValidateDirectly({
    kind: gate.kind,
    orgRole: viewer.orgRole,
    projectRole: project.myRole,
    userId: viewer.userId,
    approverIds: gateApproverIds(project, gate),
  })
}

/** Its requester, or the manager, withdraws a pending request. */
export function canWithdraw(viewer: Viewer, project: Project, gate: Gate) {
  return gate.requestedBy === viewer.userId || canDrive(viewer, project)
}

/** The project manager, or an admin: starts and closes, sets criteria and approvers. */
export function canDrive(viewer: Viewer, project: Project) {
  return (
    canEditProject({ orgRole: viewer.orgRole, projectRole: project.myRole }) &&
    project.status !== 'closed'
  )
}

/** "Production → Recette", "Lancement du projet", "Recette du projet". */
export function gateTitle(project: Project, gate: Pick<Gate, 'kind' | 'phaseId'>) {
  if (gate.kind === 'launch') return { from: 'Lancement du projet', to: null }
  if (gate.kind === 'acceptance') return { from: 'Recette du projet', to: null }
  const index = project.phases.findIndex((phase) => phase.id === gate.phaseId)
  const phase = project.phases[index]
  const next = project.phases[index + 1]
  return { from: phase?.name ?? 'Phase', to: next?.name ?? 'Recette' }
}

/** What validating the gate does, in a sentence (the decision panel's button). */
export function approveLabel(project: Project, gate: Gate) {
  if (gate.kind === 'launch') return 'Approuver le lancement'
  if (gate.kind === 'acceptance') return 'Valider la recette'
  return `Valider le passage en ${gateTitle(project, gate).to}`
}

export const GATE_STATUS_LABELS: Record<GateStatus, string> = {
  pending: 'En attente',
  approved: 'Validé',
  approved_with_reservations: 'Validé avec réserves',
  rejected: 'Refusé',
  cancelled: 'Retiré',
}

export const DECISION_LABELS: Record<Decision, string> = {
  approve: 'Validé',
  approve_with_reservations: 'Validé avec réserves',
  reject: 'Refusé',
}

/** Name of a team member, "Vous" for the viewer, or a dash for someone gone. */
export function personName(project: Project, userId: string | null, viewerId: string) {
  if (!userId) return '—'
  if (userId === viewerId) return 'Vous'
  return project.members.find((m) => m.userId === userId)?.name ?? 'Ancien membre'
}

/** A request awaiting the viewer's decision (GET /api/projects/awaiting). */
export interface AwaitingGate {
  id: string
  /** `spec`: a validation of the cahier des charges; `id` is then the version asked. */
  kind: GateKind | 'spec'
  phaseId: string | null
  message: string | null
  createdAt: string
  requesterName: string | null
  projectId: string
  projectName: string
  projectIcon: ProjectIcon
  phaseName: string | null
  nextPhaseName: string | null
  criteria: { total: number; done: number }
}

/** Under the projects key: a project change (realtime.ts) refreshes it too. */
export const awaitingQuery = queryOptions({
  queryKey: [...PROJECTS_KEY, 'awaiting'],
  queryFn: async () => (await api<{ gates: AwaitingGate[] }>('/projects/awaiting')).gates,
})

/** "Passer de Production à Recette", "Lancer le projet", "Recette du projet". */
export function awaitingTitle(gate: AwaitingGate) {
  if (gate.kind === 'spec') return 'Valider le cahier des charges'
  if (gate.kind === 'launch') return 'Lancer le projet'
  if (gate.kind === 'acceptance') return 'Valider la recette'
  return `Passer de ${gate.phaseName ?? 'la phase'} à ${gate.nextPhaseName ?? 'la recette'}`
}

/** "il y a 2 h", "le 6 janv.". */
export function ago(iso: string) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
  if (minutes < 1) return 'à l’instant'
  if (minutes < 60) return `il y a ${minutes} min`
  if (minutes < 24 * 60) return `il y a ${Math.round(minutes / 60)} h`
  return `le ${formatDay(iso.slice(0, 10))}`
}

/** Where a decision is taken. */
export const examine = (gate: AwaitingGate) =>
  gate.kind === 'spec'
    ? {
        to: '/projets/$projectId/cahier-des-charges' as const,
        params: { projectId: gate.projectId },
        search: { version: gate.id },
      }
    : {
        to: '/projets/$projectId/validations/$gateId' as const,
        params: { projectId: gate.projectId, gateId: gate.id },
      }
