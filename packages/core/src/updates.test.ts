import { describe, expect, it } from 'vitest'
import { hasUnreadNotes, isNewerVersion, parseReleaseNotes, type ReleaseNotes } from './updates'

const CHANGELOG = `# Changelog

## [0.4.0](https://github.com/o/r/compare/v0.3.0...v0.4.0) (2026-12-28)


### ⚠ BREAKING CHANGES

* sauvegardez la base avant de mettre à jour.

### Nouveautés

* les étapes sont annoncées dans Slack ([#15](https://github.com/o/r/issues/15)) ([48cb738](https://github.com/o/r/commit/48cb738))
* **web:** calendar view ([9bdd570](https://github.com/o/r/commit/9bdd570)), closes [#3](https://github.com/o/r/issues/3)


### Corrections

* une page piégée ne bloque plus l'API (#5)

### Divers

* rename the product

## 0.1.0 (2026-12-01)

### Nouveautés

* add a profile photo

## Changelog

* not a release
`

describe('parseReleaseNotes', () => {
  const [latest, first, ...rest] = parseReleaseNotes(CHANGELOG)

  it('reads each version with its date and sections, without links nor scopes', () => {
    expect(latest).toEqual({
      version: '0.4.0',
      date: '2026-12-28',
      breaking: ['Sauvegardez la base avant de mettre à jour.'],
      features: ['Les étapes sont annoncées dans Slack', 'Calendar view'],
      fixes: ["Une page piégée ne bloque plus l'API"],
    })
  })

  it('reads a first version without a link, and stops at a heading that is not one', () => {
    expect(first).toMatchObject({ version: '0.1.0', features: ['Add a profile photo'] })
    expect(rest).toEqual([])
  })

  it('reads a release body with Windows line ends', () => {
    const [notes] = parseReleaseNotes('## [1.0.0](u) (2026-03-01)\r\n### Corrections\r\n* x\r\n')
    expect(notes).toMatchObject({ version: '1.0.0', date: '2026-03-01', fixes: ['X'] })
  })

  it('leaves a line that starts with a file name as written', () => {
    const [notes] = parseReleaseNotes(
      "## 1.0.0\n### Corrections\n* deploy/.env change\n* l'API répond\n",
    )
    expect(notes?.fixes).toEqual(['deploy/.env change', "L'API répond"])
  })
})

describe('isNewerVersion', () => {
  it('compares numbers, not text', () => {
    expect(isNewerVersion('0.10.0', '0.9.3')).toBe(true)
    expect(isNewerVersion('v1.0.0', '0.9.9')).toBe(true)
    expect(isNewerVersion('0.4.0', '0.4.0')).toBe(false)
    expect(isNewerVersion('0.3.9', '0.4.0')).toBe(false)
    expect(isNewerVersion('nightly', '0.4.0')).toBe(false)
  })
})

describe('hasUnreadNotes', () => {
  const notes: ReleaseNotes = {
    version: '0.5.0',
    date: '2027-01-10',
    breaking: [],
    features: ['X'],
    fixes: [],
  }
  const memberSince = '2026-12-01T10:00:00.000Z'

  it('points a member to the notes until they open them', () => {
    expect(hasUnreadNotes({ notes, seen: null, memberSince })).toBe(true)
    expect(hasUnreadNotes({ notes, seen: '0.4.0', memberSince })).toBe(true)
    expect(hasUnreadNotes({ notes, seen: '0.5.0', memberSince })).toBe(false)
  })

  it('says nothing to someone who joined after it, nor without notes', () => {
    expect(hasUnreadNotes({ notes, seen: null, memberSince: '2027-02-01T00:00:00Z' })).toBe(false)
    expect(hasUnreadNotes({ notes: null, seen: null, memberSince })).toBe(false)
    expect(hasUnreadNotes({ notes: { ...notes, features: [] }, seen: null, memberSince })).toBe(
      false,
    )
  })
})
