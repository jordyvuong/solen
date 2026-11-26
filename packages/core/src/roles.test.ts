import { describe, expect, it } from 'vitest'
import { ROLES, isRole } from './roles'

describe('isRole', () => {
  it('accepts the six roles of the specification', () => {
    expect(ROLES).toHaveLength(6)
    for (const role of ROLES) expect(isRole(role)).toBe(true)
  })

  it('rejects anything else', () => {
    expect(isRole('owner')).toBe(false)
    expect(isRole(undefined)).toBe(false)
  })
})
