import { describe, expect, it } from 'vitest'
import {
  handOverError,
  projectsToHandOver,
  removalError,
  roleChangeError,
  splitEmails,
} from './members'

describe('splitEmails', () => {
  it('reads addresses separated by commas, semicolons, spaces and new lines', () => {
    expect(splitEmails('a@x.fr, b@x.fr;c@x.fr\nd@x.fr  e@x.fr')).toEqual({
      emails: ['a@x.fr', 'b@x.fr', 'c@x.fr', 'd@x.fr', 'e@x.fr'],
      invalid: [],
    })
  })

  it('reads addresses copied from an address book', () => {
    expect(splitEmails('Marie Durand <Marie@X.fr>, "Paul, Martin" <paul@x.fr>').emails).toEqual([
      'marie@x.fr',
      'paul@x.fr',
    ])
  })

  it('drops duplicates, whatever their case', () => {
    expect(splitEmails('a@x.fr A@X.FR').emails).toEqual(['a@x.fr'])
  })

  it('returns what is not an address apart', () => {
    expect(splitEmails('a@x.fr marie b@')).toEqual({ emails: ['a@x.fr'], invalid: ['marie', 'b@'] })
  })
})

describe('roleChangeError', () => {
  const base = { isSelf: false, currentRole: 'admin', nextRole: 'member', adminCount: 2 } as const

  it('lets an admin change another member’s role', () => {
    expect(roleChangeError(base)).toBeNull()
  })

  it('keeps at least one admin', () => {
    expect(roleChangeError({ ...base, adminCount: 1 })).toBe('last_admin')
    expect(roleChangeError({ ...base, adminCount: 1, nextRole: 'admin' })).toBeNull()
  })

  it('leaves one’s own role to another admin', () => {
    expect(roleChangeError({ ...base, isSelf: true })).toBe('cannot_change_own_role')
  })
})

describe('removalError', () => {
  it('refuses removing oneself or the last admin', () => {
    expect(removalError({ isSelf: true, role: 'member', adminCount: 1 })).toBe('cannot_remove_self')
    expect(removalError({ isSelf: false, role: 'admin', adminCount: 1 })).toBe('last_admin')
    expect(removalError({ isSelf: false, role: 'admin', adminCount: 2 })).toBeNull()
    expect(removalError({ isSelf: false, role: 'member', adminCount: 1 })).toBeNull()
  })
})

describe('hand-over', () => {
  const managers = [
    { projectId: 'p1', userId: 'marc' },
    { projectId: 'p2', userId: 'marc' },
    { projectId: 'p2', userId: 'lea' },
    { projectId: 'p3', userId: 'lea' },
  ]

  it('needs a successor where the person is the only project manager', () => {
    expect(projectsToHandOver('marc', managers)).toEqual(['p1'])
    expect(projectsToHandOver('paul', managers)).toEqual([])
  })

  it('checks each successor', () => {
    const members = new Set(['marc', 'lea'])
    expect(handOverError('marc', ['p1'], { p1: 'lea' }, members)).toBeNull()
    expect(handOverError('marc', ['p1'], {}, members)).toBe('successor_required')
    expect(handOverError('marc', ['p1'], { p1: 'marc' }, members)).toBe('invalid_successor')
    expect(handOverError('marc', ['p1'], { p1: 'paul' }, members)).toBe('invalid_successor')
  })
})
