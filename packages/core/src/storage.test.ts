import { describe, expect, it } from 'vitest'
import { isDiskNearlyFull } from './storage'

describe('isDiskNearlyFull', () => {
  it('warns from 80 % in use', () => {
    expect(isDiskNearlyFull(100, 21)).toBe(false)
    expect(isDiskNearlyFull(100, 20)).toBe(true)
    expect(isDiskNearlyFull(100, 0)).toBe(true)
  })
  it('does not warn about a disk of unknown size', () => {
    expect(isDiskNearlyFull(0, 0)).toBe(false)
  })
})
