import { describe, expect, it } from 'vitest'
import {
  canEditProject,
  canViewProject,
  hasProjectManager,
  isDateRange,
  isIsoDate,
  isReadOnly,
  isReorder,
} from './projects'

describe('project rights', () => {
  it('lets admins and executives see every project, others only theirs', () => {
    expect(canViewProject({ orgRole: 'admin', projectRole: null })).toBe(true)
    expect(canViewProject({ orgRole: 'executive', projectRole: null })).toBe(true)
    expect(canViewProject({ orgRole: 'member', projectRole: null })).toBe(false)
    expect(canViewProject({ orgRole: 'member', projectRole: 'guest' })).toBe(true)
  })

  it('lets the project manager and admins edit, not the rest of the team', () => {
    expect(canEditProject({ orgRole: 'member', projectRole: 'project_manager' })).toBe(true)
    expect(canEditProject({ orgRole: 'admin', projectRole: null })).toBe(true)
    expect(canEditProject({ orgRole: 'executive', projectRole: null })).toBe(false)
    for (const projectRole of ['approver', 'contributor', 'guest'] as const) {
      expect(canEditProject({ orgRole: 'member', projectRole })).toBe(false)
    }
  })

  it('archives closed projects as read-only', () => {
    expect(isReadOnly('closed')).toBe(true)
    expect(isReadOnly('in_progress')).toBe(false)
  })

  it('requires a project manager in the team', () => {
    expect(hasProjectManager(['contributor', 'project_manager'])).toBe(true)
    expect(hasProjectManager(['approver', 'guest'])).toBe(false)
    expect(hasProjectManager([])).toBe(false)
  })
})

describe('dates', () => {
  it('accepts real calendar dates only', () => {
    expect(isIsoDate('2026-03-20')).toBe(true)
    expect(isIsoDate('2026-02-30')).toBe(false)
    expect(isIsoDate('2026-3-20')).toBe(false)
    expect(isIsoDate('2026-03-20T10:00:00Z')).toBe(false)
  })

  it('accepts open ranges and refuses an end before the start', () => {
    expect(isDateRange(null, null)).toBe(true)
    expect(isDateRange('2026-01-06', null)).toBe(true)
    expect(isDateRange('2026-01-06', '2026-01-06')).toBe(true)
    expect(isDateRange('2026-01-06', '2026-01-05')).toBe(false)
    expect(isDateRange('2026-01-06', 'soon')).toBe(false)
  })
})

describe('phase order', () => {
  it('accepts a permutation of the current phases only', () => {
    expect(isReorder(['a', 'b', 'c'], ['c', 'a', 'b'])).toBe(true)
    expect(isReorder(['a', 'b', 'c'], ['a', 'b'])).toBe(false)
    expect(isReorder(['a', 'b'], ['a', 'a'])).toBe(false)
    expect(isReorder(['a', 'b'], ['a', 'x'])).toBe(false)
  })
})
