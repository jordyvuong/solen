/**
 * Phase gate rules: a phase closes on evidence (see docs/adr/0004-portes-et-validations.md).
 * Pure functions: no database, no network.
 */

export type CriterionStatus = 'unchecked' | 'checked' | 'waived'

export interface GateCriterion {
  id: string
  status: CriterionStatus
}

export interface GatePurchases {
  /** Ids of the phase's orders that have not been received yet. */
  unreceivedOrderIds: string[]
  /** Spent amount exceeds the phase budget. */
  budgetExceeded: boolean
  /** The overrun has been justified and approved. */
  overrunJustified: boolean
}

export interface GateInput {
  criteria: GateCriterion[]
  /** Present only when the purchases module is enabled for the project. */
  purchases?: GatePurchases
}

export type GateBlocker =
  | { kind: 'no_criteria' }
  | { kind: 'criterion_unchecked'; criterionId: string }
  | { kind: 'order_not_received'; orderId: string }
  | { kind: 'budget_exceeded_unjustified' }

export type GateResult = { canValidate: true } | { canValidate: false; blockers: GateBlocker[] }

/**
 * A phase can be validated only when every criterion is checked or explicitly waived,
 * and, if purchases are tracked, every order is received and any overrun is justified.
 * A phase closes on proof: a gate without criteria cannot be validated.
 */
export function evaluatePhaseGate(input: GateInput): GateResult {
  const blockers: GateBlocker[] = []

  if (input.criteria.length === 0) {
    blockers.push({ kind: 'no_criteria' })
  }

  for (const criterion of input.criteria) {
    if (criterion.status === 'unchecked') {
      blockers.push({ kind: 'criterion_unchecked', criterionId: criterion.id })
    }
  }

  if (input.purchases) {
    for (const orderId of input.purchases.unreceivedOrderIds) {
      blockers.push({ kind: 'order_not_received', orderId })
    }
    if (input.purchases.budgetExceeded && !input.purchases.overrunJustified) {
      blockers.push({ kind: 'budget_exceeded_unjustified' })
    }
  }

  return blockers.length === 0 ? { canValidate: true } : { canValidate: false, blockers }
}
