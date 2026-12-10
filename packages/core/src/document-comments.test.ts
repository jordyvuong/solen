import { describe, expect, it } from 'vitest'
import {
  canBeMentioned,
  canDeleteComment,
  canEditComment,
  mentionsIn,
  parseAnchor,
  quoteOf,
} from './document-comments'

const position = (clock: number) => ({
  type: { client: 7, clock: 0 },
  tname: null,
  item: { client: 7, clock },
  assoc: 0,
})

describe('parseAnchor', () => {
  it('keeps two relative positions', () => {
    const anchor = parseAnchor({ from: position(1), to: position(9) })
    expect(anchor?.to).toEqual(position(9))
  })
  it('refuses anything else', () => {
    expect(parseAnchor(null)).toBeNull()
    expect(parseAnchor('x')).toBeNull()
    expect(parseAnchor({ from: position(1) })).toBeNull()
    expect(parseAnchor({ from: position(1), to: [] })).toBeNull()
    expect(parseAnchor({ from: position(1), to: { evil: true } })).toBeNull()
    expect(parseAnchor({ from: position(1), to: { item: { client: 'a', clock: 1 } } })).toBeNull()
    expect(parseAnchor({ from: position(1), to: { tname: 'x'.repeat(700) } })).toBeNull()
  })
})

describe('who may change a comment', () => {
  const member = { orgRole: 'member', projectRole: 'contributor' } as const
  const manager = { orgRole: 'member', projectRole: 'project_manager' } as const
  const admin = { orgRole: 'admin', projectRole: null } as const
  it('edits only its own', () => {
    expect(canEditComment('a', 'a')).toBe(true)
    expect(canEditComment('a', 'b')).toBe(false)
    expect(canEditComment(null, 'b')).toBe(false)
  })
  it('deletes its own, or as manager or admin', () => {
    expect(canDeleteComment(member, 'a', 'a')).toBe(true)
    expect(canDeleteComment(member, 'a', 'b')).toBe(false)
    expect(canDeleteComment(manager, 'a', 'b')).toBe(true)
    expect(canDeleteComment(admin, null, 'b')).toBe(true)
  })
})

describe('mentionsIn', () => {
  const people = [
    { id: '1', name: 'Anne' },
    { id: '2', name: 'Anne Martin' },
    { id: '3', name: 'Léa Martin' },
  ]
  it('finds the people named after an @', () => {
    expect(mentionsIn('Voyez avec @Léa Martin, merci', people)).toEqual(['3'])
  })
  it('prefers the longest name', () => {
    expect(mentionsIn('@Anne Martin peut valider', people)).toEqual(['2'])
    expect(mentionsIn('@Anne peut valider', people)).toEqual(['1'])
  })
  it('ignores a name without @, inside a word, or in an address', () => {
    expect(mentionsIn('Léa Martin', people)).toEqual([])
    expect(mentionsIn('@Annette', people)).toEqual([])
    expect(mentionsIn('mail@Anne', people)).toEqual([])
  })
  it('counts a person once', () => {
    expect(mentionsIn('@Anne, @Anne et @Léa Martin', people).sort()).toEqual(['1', '3'])
  })
})

describe('quoteOf', () => {
  it('flattens white space and cuts a long passage', () => {
    expect(quoteOf('  un\n  deux ')).toBe('un deux')
    const long = quoteOf('mot '.repeat(200))
    expect(long.length).toBe(300)
    expect(long.endsWith('…')).toBe(true)
  })

  it('names guests on a task, not on the specification', () => {
    expect(canBeMentioned('guest', 'task')).toBe(true)
    expect(canBeMentioned('guest', 'document')).toBe(false)
    expect(canBeMentioned('contributor', 'document')).toBe(true)
  })
})
