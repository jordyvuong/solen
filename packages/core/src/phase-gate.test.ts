import { describe, expect, it } from 'vitest'
import { evaluatePhaseGate } from './phase-gate'

describe('evaluatePhaseGate', () => {
  it('validates when every criterion is checked or waived', () => {
    const result = evaluatePhaseGate({
      criteria: [
        { id: 'c1', status: 'checked' },
        { id: 'c2', status: 'waived' },
      ],
    })
    expect(result).toEqual({ canValidate: true })
  })

  it('blocks a gate without criteria: a phase closes on proof', () => {
    expect(evaluatePhaseGate({ criteria: [] })).toEqual({
      canValidate: false,
      blockers: [{ kind: 'no_criteria' }],
    })
  })

  it('lists every unchecked criterion', () => {
    const result = evaluatePhaseGate({
      criteria: [
        { id: 'c1', status: 'unchecked' },
        { id: 'c2', status: 'checked' },
        { id: 'c3', status: 'unchecked' },
      ],
    })
    expect(result).toEqual({
      canValidate: false,
      blockers: [
        { kind: 'criterion_unchecked', criterionId: 'c1' },
        { kind: 'criterion_unchecked', criterionId: 'c3' },
      ],
    })
  })

  describe('with the purchases module enabled', () => {
    const criteria = [{ id: 'c1', status: 'checked' as const }]

    it('blocks while an order is not received', () => {
      const result = evaluatePhaseGate({
        criteria,
        purchases: { unreceivedOrderIds: ['o1'], budgetExceeded: false, overrunJustified: false },
      })
      expect(result).toEqual({
        canValidate: false,
        blockers: [{ kind: 'order_not_received', orderId: 'o1' }],
      })
    })

    it('blocks an unjustified budget overrun', () => {
      const result = evaluatePhaseGate({
        criteria,
        purchases: { unreceivedOrderIds: [], budgetExceeded: true, overrunJustified: false },
      })
      expect(result).toEqual({
        canValidate: false,
        blockers: [{ kind: 'budget_exceeded_unjustified' }],
      })
    })

    it('accepts a justified budget overrun', () => {
      const result = evaluatePhaseGate({
        criteria,
        purchases: { unreceivedOrderIds: [], budgetExceeded: true, overrunJustified: true },
      })
      expect(result).toEqual({ canValidate: true })
    })
  })
})
