/**
 * Gates: the validations that move a project along its life cycle (decisions in
 * docs/adr/0004-portes-et-validations.md). Pure functions.
 *
 *   draft ──launch gate (if the organization asks for it)──▶ approved ──start──▶
 *   in_progress (phase gates, one by one)
 *         ──last phase done──▶ acceptance ──acceptance gate──▶ (manager closes) closed
 */
import type { PhaseStatus, ProjectStatus } from './projects'
import type { OrgRole, ProjectRole } from './roles'

/** What a gate validates: the project's launch, a phase, or the final acceptance. */
export const GATE_KINDS = ['launch', 'phase', 'acceptance'] as const
export type GateKind = (typeof GATE_KINDS)[number]

export const GATE_STATUSES = [
  'pending',
  'approved',
  'approved_with_reservations',
  'rejected',
  'cancelled',
] as const
export type GateStatus = (typeof GATE_STATUSES)[number]

/** "valider, refuser, valider avec réserves" (cahier des charges, porte de phase). */
export const DECISIONS = ['approve', 'approve_with_reservations', 'reject'] as const
export type Decision = (typeof DECISIONS)[number]

export const MAX_CRITERIA = 20
export const CRITERION_LABEL_MAX = 200
export const COMMENT_MAX = 2000
export const MAX_RESERVATIONS = 10
export const RESERVATION_MAX = 200

/** Approvers of a phase are team members who validate: approvers and project managers. */
export function canBeApprover(role: ProjectRole | null): boolean {
  return role === 'approver' || role === 'project_manager'
}

/**
 * Who may ask for a gate. The launch is the project manager's (or an admin's):
 * the project itself is at stake. A phase or the acceptance can be asked for by
 * the whole team, guests aside: those who did the work know when it is done.
 */
export function canRequestGate(
  kind: GateKind,
  access: { orgRole: OrgRole; projectRole: ProjectRole | null },
): boolean {
  if (access.orgRole === 'admin') return true
  if (kind === 'launch') return access.projectRole === 'project_manager'
  return access.projectRole !== null && access.projectRole !== 'guest'
}

/** Who may decide on a gate, and whether that decision is a self-validation. */
export interface DecisionContext {
  kind: GateKind
  orgRole: OrgRole
  projectRole: ProjectRole | null
  userId: string
  /** Designated approvers: of the phase (phase gate) or the project's approvers (acceptance). */
  approverIds: readonly string[]
  /** Who asked for it: no one decides on their own request. */
  requestedBy: string | null
}

/** The designated approvers who decide on a request: all of them but its requester. */
export function decidingApprovers(context: Pick<DecisionContext, 'approverIds' | 'requestedBy'>) {
  return context.approverIds.filter((id) => id !== context.requestedBy)
}

/**
 * - Launch: one member of the direction (executive) or an admin.
 * - Phase and acceptance: the designated approvers, except the requester (no
 *   one decides on their own request). Without any other, the project manager
 *   (or an admin) decides; on their own request, that is a self-validation.
 */
export function canDecide(context: DecisionContext): boolean {
  if (context.kind === 'launch') {
    return context.orgRole === 'executive' || context.orgRole === 'admin'
  }
  const approvers = decidingApprovers(context)
  if (approvers.length > 0) return approvers.includes(context.userId)
  return context.projectRole === 'project_manager' || context.orgRole === 'admin'
}

/** Deciding on one's own request, for want of anyone else: traced as such. */
export function isSelfValidation(context: DecisionContext): boolean {
  return (
    context.kind !== 'launch' &&
    decidingApprovers(context).length === 0 &&
    context.userId === context.requestedBy
  )
}

/**
 * No one else to decide (no other designated approver), and this person may
 * decide: they validate the phase or the acceptance directly, in one step,
 * without asking themselves for permission. Traced as a self-validation.
 */
export function canValidateDirectly(context: Omit<DecisionContext, 'requestedBy'>): boolean {
  const own = { ...context, requestedBy: context.userId }
  return context.kind !== 'launch' && decidingApprovers(own).length === 0 && canDecide(own)
}

/** What is wrong with a decision as given, if anything. */
export function decisionError(
  decision: Decision,
  comment: string | null | undefined,
  reservations: readonly string[],
): 'comment_required' | 'reservations_required' | null {
  // "Un refus exige un commentaire."
  if (decision === 'reject' && !comment?.trim()) return 'comment_required'
  if (decision === 'approve_with_reservations' && reservations.length === 0) {
    return 'reservations_required'
  }
  return null
}

/**
 * Where a gate stands after its decisions. One refusal closes it; otherwise it
 * waits for every deciding approver (`decidingApprovers`; one decision suffices
 * for a launch or without any). Any reservation makes it "approved with reservations".
 */
export function gateOutcome(
  approverIds: readonly string[],
  decisions: readonly { approverId: string; decision: Decision }[],
  { anyOne }: { anyOne: boolean },
): Exclude<GateStatus, 'cancelled'> {
  if (decisions.some((d) => d.decision === 'reject')) return 'rejected'
  const approved = decisions.filter((d) => d.decision !== 'reject')
  const complete = anyOne
    ? approved.length > 0
    : approverIds.every((id) => approved.some((d) => d.approverId === id))
  if (!complete) return 'pending'
  return approved.some((d) => d.decision === 'approve_with_reservations')
    ? 'approved_with_reservations'
    : 'approved'
}

/**
 * Validation rules an admin sets for the organization ("Les validations suivent
 * des règles configurables par l'administrateur"). Purchase thresholds join later.
 */
export interface ValidationSettings {
  /** The direction approves each launch. Off by default: the manager starts the project. */
  launchApproval: boolean
}

export const DEFAULT_VALIDATION_SETTINGS: ValidationSettings = { launchApproval: false }

/** Which gate a project can ask for in its current status, if any. */
export function requestableGate(
  status: ProjectStatus,
  settings: ValidationSettings = DEFAULT_VALIDATION_SETTINGS,
): GateKind | null {
  if (status === 'draft') return settings.launchApproval ? 'launch' : null
  if (status === 'in_progress') return 'phase'
  if (status === 'acceptance') return 'acceptance'
  return null
}

/**
 * A project starts once its launch is approved, or straight from the draft when
 * the organization does not ask for that approval.
 */
export function canStart(
  status: ProjectStatus,
  settings: ValidationSettings = DEFAULT_VALIDATION_SETTINGS,
): boolean {
  return status === 'approved' || (status === 'draft' && !settings.launchApproval)
}

/**
 * Phases run one after another: those started (in progress, in review, done)
 * come first. A new order must keep them where they are; only phases still to
 * come move.
 */
export function canReorderPhases(
  current: readonly { id: string; status: PhaseStatus }[],
  next: readonly string[],
): boolean {
  const started = current.filter((phase) => phase.status !== 'upcoming')
  return started.every((phase, index) => next[index] === phase.id)
}

/** A phase in review or done is frozen: its criteria, approvers and existence. */
export function isPhaseLocked(status: PhaseStatus): boolean {
  return status === 'in_review' || status === 'done'
}

/** "le lancement", "la phase Production", "la recette": what a gate validates, in a sentence. */
export function gateSubject(kind: GateKind, phase: { name: string } | null) {
  if (kind === 'launch') return 'le lancement'
  if (kind === 'acceptance') return 'la recette'
  return `la phase ${phase?.name ?? ''}`.trim()
}
