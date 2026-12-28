import { readFileSync } from 'node:fs'
import {
  isNewerVersion,
  parseReleaseNotes,
  type AvailableRelease,
  type ReleaseNotes,
} from '@repo/core'
import { z } from 'zod'

/**
 * The running version and the published ones (ADR 0011). GitHub is asked at most once a
 * day, when an administrator uses the app; nothing about the instance is sent.
 */

const REPOSITORY = 'https://github.com/jordyvuong/solen'
const RELEASES_API = 'https://api.github.com/repos/jordyvuong/solen/releases?per_page=30'
const DAY = 24 * 60 * 60 * 1000
/** After a failed call, and the least between two asked for by hand. */
const RETRY = 60 * 60 * 1000
const BETWEEN_FORCED = 60 * 1000

const releaseList = z.array(
  z.object({
    tag_name: z.string(),
    html_url: z.url(),
    body: z.string().nullable(),
    draft: z.boolean(),
    prerelease: z.boolean(),
    published_at: z.string().nullable(),
  }),
)

export interface UpdateCheck {
  enabled: boolean
  checkedAt: string | null
  /** The last call did not get an answer. */
  failed: boolean
  /** Newest first. */
  newer: AvailableRelease[]
}

export interface Releases {
  installed: { version: string; notes: ReleaseNotes | null }
  check(options?: { force?: boolean }): Promise<UpdateCheck>
}

export function createReleases({
  version,
  changelog,
  enabled,
  fetch: request = fetch,
  now = Date.now,
}: {
  version: string
  changelog: string
  enabled: boolean
  fetch?: typeof fetch
  now?: () => number
}): Releases {
  const notes = parseReleaseNotes(changelog).find((release) => release.version === version) ?? null
  let state: UpdateCheck = { enabled, checkedAt: null, failed: false, newer: [] }
  let askedAt: number | null = null
  let pending: Promise<void> | null = null

  async function ask() {
    askedAt = now()
    try {
      const response = await request(RELEASES_API, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Solen' },
        signal: AbortSignal.timeout(5000),
      })
      if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
      const newer = releaseList
        .parse(await response.json())
        .filter((release) => !release.draft && !release.prerelease)
        // The link is shown to the administrator: nothing but this repository's.
        .filter((release) => release.html_url.startsWith(`${REPOSITORY}/`))
        .map((release) => ({ ...release, version: release.tag_name.replace(/^v/, '') }))
        .filter((release) => isNewerVersion(release.version, version))
        .sort((a, b) => (isNewerVersion(a.version, b.version) ? -1 : 1))
        .map((release): AvailableRelease => {
          const [body] = parseReleaseNotes(release.body ?? '')
          return {
            version: release.version,
            date: body?.date ?? release.published_at?.slice(0, 10) ?? null,
            breaking: body?.breaking ?? [],
            features: body?.features ?? [],
            fixes: body?.fixes ?? [],
            url: release.html_url,
          }
        })
      state = { enabled, checkedAt: new Date(now()).toISOString(), failed: false, newer }
    } catch (error) {
      console.warn('Update check failed:', error instanceof Error ? error.message : error)
      // What was last known stays.
      state = { ...state, failed: true }
    }
  }

  return {
    installed: { version, notes },
    async check({ force = false } = {}) {
      if (!enabled) return state
      const age = askedAt === null ? Infinity : now() - askedAt
      const due = force ? age >= BETWEEN_FORCED : age >= (state.failed ? RETRY : DAY)
      // One call at a time: whoever comes meanwhile waits for its answer.
      if (due && !pending) pending = ask().finally(() => (pending = null))
      await pending
      return state
    },
  }
}

/** Version and notes of this build: the root package.json and CHANGELOG.md, shipped with it. */
export function loadReleases({ enabled }: { enabled: boolean }) {
  const read = (name: string) => readFileSync(new URL(`../../../${name}`, import.meta.url), 'utf8')
  const { version } = z.object({ version: z.string() }).parse(JSON.parse(read('package.json')))
  // Without its notes the app still starts: there is only nothing new to show.
  let changelog = ''
  try {
    changelog = read('CHANGELOG.md')
  } catch {
    console.warn('CHANGELOG.md is missing: no release notes to show.')
  }
  return createReleases({ version, changelog, enabled })
}
