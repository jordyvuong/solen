import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createReleases } from '../src/releases'
import { addMember, ADMIN, createTestApp, setUp, signIn } from './harness'

const CHANGELOG = `## [0.4.0](u) (2026-12-28)

### ⚠ BREAKING CHANGES

* sauvegardez la base.

### Nouveautés

* un accueil par rôle
`

const release = (version: string, extra: object = {}) => ({
  tag_name: `v${version}`,
  html_url: `https://github.com/jordyvuong/solen/releases/tag/v${version}`,
  body: `## [${version}](u) (2027-01-14)\n### Nouveautés\n* dans la ${version} ([#9](u))\n`,
  draft: false,
  prerelease: false,
  published_at: '2027-01-14T10:00:00Z',
  ...extra,
})

/** GitHub stand-in: what it lists, how often it was asked, and whether it answers. */
const github = { releases: [] as object[], calls: 0, down: false, time: 0 }
const fakeFetch = async () => {
  github.calls++
  if (github.down) throw new Error('offline')
  return Response.json(github.releases)
}

const source = (enabled = true) =>
  createReleases({
    version: '0.4.0',
    changelog: CHANGELOG,
    enabled,
    fetch: fakeFetch as typeof fetch,
    now: () => github.time,
  })

beforeEach(() => {
  Object.assign(github, {
    releases: [
      release('0.4.0'),
      release('0.5.0'),
      release('0.10.0'),
      release('0.11.0', { prerelease: true }),
      release('0.12.0', { html_url: 'https://elsewhere.example/x' }),
    ],
    calls: 0,
    down: false,
    time: 0,
  })
})

const HOUR = 60 * 60 * 1000

describe('the update check', () => {
  it('lists the later published releases of this repository, newest first', async () => {
    const { newer, failed } = await source().check()
    expect(newer.map((r) => r.version)).toEqual(['0.10.0', '0.5.0'])
    expect(newer[1]).toMatchObject({ date: '2027-01-14', features: ['Dans la 0.5.0'] })
    expect(failed).toBe(false)
  })

  it('asks GitHub once a day, or when told to and not twice in a minute', async () => {
    const releases = source()
    await Promise.all([releases.check(), releases.check()])
    github.time = 23 * HOUR
    await releases.check()
    expect(github.calls).toBe(1)
    github.time = 25 * HOUR
    await releases.check()
    expect(github.calls).toBe(2)
    await releases.check({ force: true })
    expect(github.calls).toBe(2)
    github.time += 61_000
    await releases.check({ force: true })
    expect(github.calls).toBe(3)
  })

  it('keeps what it knew when GitHub does not answer, and tries again an hour later', async () => {
    const releases = source()
    await releases.check()
    github.down = true
    github.time = 25 * HOUR
    const state = await releases.check()
    expect(state.failed).toBe(true)
    expect(state.newer).toHaveLength(2)
    github.time += HOUR
    await releases.check()
    expect(github.calls).toBe(3)
  })

  it('never calls when turned off', async () => {
    expect(await source(false).check({ force: true })).toMatchObject({ enabled: false, newer: [] })
    expect(github.calls).toBe(0)
  })
})

const t = createTestApp({ releases: source() })
afterAll(() => t.close())

const LEA = { name: 'Léa Martin', email: 'lea@dupont.example', password: 'lea long secret' }

describe('GET /api/updates', () => {
  beforeEach(async () => {
    await t.reset()
    await setUp(t)
    await addMember(t, LEA)
  })

  it('gives a member the notes of the version, without what concerns the server', async () => {
    const lea = await signIn(t, LEA.email, LEA.password)
    const { body } = await lea.get('/api/updates').expect(200)
    expect(body).toEqual({
      current: {
        version: '0.4.0',
        notes: {
          version: '0.4.0',
          date: '2026-12-28',
          breaking: [],
          features: ['Un accueil par rôle'],
          fixes: [],
        },
      },
      check: null,
    })
    await lea.post('/api/updates/check').expect(403)
  })

  it('tells an administrator what is out', async () => {
    const admin = await signIn(t, ADMIN.email, ADMIN.password)
    const { body } = await admin.post('/api/updates/check').expect(200)
    expect(body.current.notes.breaking).toEqual(['Sauvegardez la base.'])
    expect(body.check.newer[0]).toMatchObject({ version: '0.10.0' })
  })
})
