import { describe, expect, it } from 'vitest'
import {
  canEditProject,
  canUndoCreation,
  isPurgeDue,
  trashPurgeDate,
  isProjectCode,
  suggestProjectCode,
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

describe('project code', () => {
  it('accepts 2 to 6 capitals or digits, starting with a letter', () => {
    expect(isProjectCode('LYO')).toBe(true)
    expect(isProjectCode('A1')).toBe(true)
    expect(isProjectCode('ABCDEF')).toBe(true)
    expect(isProjectCode('A')).toBe(false)
    expect(isProjectCode('ABCDEFG')).toBe(false)
    expect(isProjectCode('1AB')).toBe(false)
    expect(isProjectCode('lyo')).toBe(false)
  })

  it('proposes initials, or the start of a single word', () => {
    expect(suggestProjectCode('Borne salon Lyon')).toBe('BSL')
    expect(suggestProjectCode('Visite de la cave à vins')).toBe('VCV')
    expect(suggestProjectCode('Application')).toBe('APP')
    expect(suggestProjectCode('Éclairage')).toBe('ECL')
    expect(suggestProjectCode('2027 expo')).toBe('P202')
    expect(suggestProjectCode('')).toBe('PRJ')
    for (const name of ['Borne salon Lyon', 'a', '42', 'Été 2027 !']) {
      expect(isProjectCode(suggestProjectCode(name))).toBe(true)
    }
  })

  it('adds a number when the code is taken', () => {
    expect(suggestProjectCode('Application', ['APP'])).toBe('APP2')
    expect(suggestProjectCode('Application', ['APP', 'APP2'])).toBe('APP3')
    expect(suggestProjectCode('Borne salon Lyon Est', ['BSL'])).toBe('BSL2')
  })
})

describe('undoing a creation', () => {
  const createdAt = new Date('2027-01-06T10:00:00Z')
  it('is open to the author for ten minutes', () => {
    const project = { createdBy: 'u1', createdAt }
    expect(canUndoCreation(project, 'u1', new Date('2027-01-06T10:09:00Z'))).toBe(true)
    expect(canUndoCreation(project, 'u1', new Date('2027-01-06T10:11:00Z'))).toBe(false)
    expect(canUndoCreation(project, 'u2', new Date('2027-01-06T10:01:00Z'))).toBe(false)
    expect(canUndoCreation({ createdBy: null, createdAt }, 'u1', createdAt)).toBe(false)
  })
})

describe('trash', () => {
  it('keeps a project thirty days before deleting it for good', () => {
    const deletedAt = new Date('2027-01-06T10:00:00Z')
    expect(trashPurgeDate(deletedAt).toISOString()).toBe('2027-02-05T10:00:00.000Z')
    expect(isPurgeDue(deletedAt, new Date('2027-02-05T09:59:00Z'))).toBe(false)
    expect(isPurgeDue(deletedAt, new Date('2027-02-05T10:00:00Z'))).toBe(true)
  })
})
