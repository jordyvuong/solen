import { canDecide, canEditProject, type Decision, type GateStatus, type OrgRole } from '@repo/core'
import type { Gate, Phase, Project } from './projects'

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
  })
}

/** The project manager, or an admin: requests, withdraws, starts and closes. */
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
