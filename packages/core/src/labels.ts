/**
 * The French words for the values of a project, shared by the interface and by what the
 * server writes (the export of a project).
 */
import type { Decision, GateStatus } from './gates'
import type { PhaseStatus, ProjectStatus } from './projects'
import type { ProjectRole } from './roles'
import type { TaskPriority, TaskStatus } from './tasks'

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  draft: 'Brouillon',
  approved: 'Validé',
  in_progress: 'En cours',
  acceptance: 'Recette',
  closed: 'Clôturé',
}

export const PHASE_STATUS_LABELS: Record<PhaseStatus, string> = {
  upcoming: 'À venir',
  in_progress: 'En cours',
  in_review: 'En validation',
  done: 'Terminée',
}

export const PROJECT_ROLE_LABELS: Record<ProjectRole, string> = {
  project_manager: 'Chef de projet',
  approver: 'Valideur',
  contributor: 'Contributeur',
  guest: 'Invité',
}

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'À faire',
  in_progress: 'En cours',
  in_review: 'En revue',
  done: 'Terminé',
}

export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  none: 'Aucune',
  low: 'Basse',
  medium: 'Moyenne',
  high: 'Haute',
  urgent: 'Urgente',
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
