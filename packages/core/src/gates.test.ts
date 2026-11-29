import { describe, expect, it } from 'vitest'
import {
  canBeApprover,
  canDecide,
  canStart,
  canReorderPhases,
  decisionError,
  gateOutcome,
  isPhaseLocked,
  isSelfValidation,
  requestableGate,
  type DecisionContext,
} from './gates'

const base: DecisionContext = {
  kind: 'phase',
  orgRole: 'member',
  projectRole: 'contributor',
  userId: 'u1',
  approverIds: [],
}

describe('who decides', () => {
  it('leaves the launch to the direction or an admin', () => {
    expect(canDecide({ ...base, kind: 'launch', orgRole: 'executive' })).toBe(true)
    expect(canDecide({ ...base, kind: 'launch', orgRole: 'admin' })).toBe(true)
    expect(
      canDecide({ ...base, kind: 'launch', orgRole: 'member', projectRole: 'project_manager' }),
    ).toBe(false)
  })

  it('leaves a phase to its designated approvers', () => {
    const context = { ...base, approverIds: ['u2', 'u3'] }
    expect(canDecide({ ...context, userId: 'u2', projectRole: 'approver' })).toBe(true)
    // Not designated: even the manager does not decide.
    expect(canDecide({ ...context, projectRole: 'project_manager' })).toBe(false)
    expect(isSelfValidation(context)).toBe(false)
  })

  it('lets the manager validate alone when there is no approver, as a self-validation', () => {
    expect(canDecide({ ...base, projectRole: 'project_manager' })).toBe(true)
    expect(canDecide({ ...base, orgRole: 'admin', projectRole: null })).toBe(true)
    expect(canDecide(base)).toBe(false)
    expect(isSelfValidation(base)).toBe(true)
    expect(isSelfValidation({ ...base, kind: 'launch' })).toBe(false)
  })

  it('takes approvers among approvers and project managers', () => {
    expect(canBeApprover('approver')).toBe(true)
    expect(canBeApprover('project_manager')).toBe(true)
    expect(canBeApprover('contributor')).toBe(false)
    expect(canBeApprover('guest')).toBe(false)
    expect(canBeApprover(null)).toBe(false)
  })
})

describe('decisions', () => {
  it('requires a comment to refuse and reservations to approve with reservations', () => {
    expect(decisionError('reject', '  ', [])).toBe('comment_required')
    expect(decisionError('reject', 'Il manque le rendu', [])).toBeNull()
    expect(decisionError('approve_with_reservations', null, [])).toBe('reservations_required')
    expect(decisionError('approve_with_reservations', null, ['Corriger le flou'])).toBeNull()
    expect(decisionError('approve', null, [])).toBeNull()
  })

  it('waits for every approver, closes on one refusal, keeps reservations', () => {
    const all = { anyOne: false }
    expect(gateOutcome(['a', 'b'], [{ approverId: 'a', decision: 'approve' }], all)).toBe('pending')
    expect(
      gateOutcome(
        ['a', 'b'],
        [
          { approverId: 'a', decision: 'approve' },
          { approverId: 'b', decision: 'approve' },
        ],
        all,
      ),
    ).toBe('approved')
    expect(
      gateOutcome(
        ['a', 'b'],
        [
          { approverId: 'a', decision: 'approve_with_reservations' },
          { approverId: 'b', decision: 'approve' },
        ],
        all,
      ),
    ).toBe('approved_with_reservations')
    expect(gateOutcome(['a', 'b'], [{ approverId: 'b', decision: 'reject' }], all)).toBe('rejected')
  })

  it('needs one decision for a launch or without approvers', () => {
    expect(gateOutcome([], [], { anyOne: true })).toBe('pending')
    expect(gateOutcome([], [{ approverId: 'x', decision: 'approve' }], { anyOne: true })).toBe(
      'approved',
    )
  })
})

describe('life cycle', () => {
  it('asks for the gate of the current status', () => {
    expect(requestableGate('draft')).toBeNull()
    expect(requestableGate('draft', { launchApproval: true })).toBe('launch')
    expect(requestableGate('approved')).toBeNull()
    expect(requestableGate('in_progress')).toBe('phase')
    expect(requestableGate('acceptance')).toBe('acceptance')
    expect(requestableGate('closed')).toBeNull()
  })

  it('starts from the draft unless the organization asks for a launch approval', () => {
    expect(canStart('draft')).toBe(true)
    expect(canStart('draft', { launchApproval: true })).toBe(false)
    expect(canStart('approved', { launchApproval: true })).toBe(true)
    expect(canStart('in_progress')).toBe(false)
  })

  it('keeps started phases in place when reordering', () => {
    const phases = [
      { id: 'a', status: 'done' as const },
      { id: 'b', status: 'in_progress' as const },
      { id: 'c', status: 'upcoming' as const },
      { id: 'd', status: 'upcoming' as const },
    ]
    expect(canReorderPhases(phases, ['a', 'b', 'd', 'c'])).toBe(true)
    expect(canReorderPhases(phases, ['b', 'a', 'c', 'd'])).toBe(false)
    expect(canReorderPhases(phases, ['a', 'c', 'b', 'd'])).toBe(false)
  })

  it('freezes a phase in review or done', () => {
    expect(isPhaseLocked('in_review')).toBe(true)
    expect(isPhaseLocked('done')).toBe(true)
    expect(isPhaseLocked('in_progress')).toBe(false)
    expect(isPhaseLocked('upcoming')).toBe(false)
  })
})
