/**
 * Release notes and versions (ADR 0011): reads the notes release-please writes, in the
 * CHANGELOG and in a GitHub release, and says which versions are newer.
 */

export interface ReleaseNotes {
  version: string
  /** `YYYY-MM-DD`. */
  date: string | null
  /** What the administrator must know before updating. */
  breaking: string[]
  features: string[]
  fixes: string[]
}

/** A published version newer than the running one. */
export interface AvailableRelease extends ReleaseNotes {
  url: string
}

type Section = 'breaking' | 'features' | 'fixes'

/** The headings of release-please-config.json, and the one it adds for breaking changes. */
const SECTIONS: Record<string, Section> = {
  '⚠ BREAKING CHANGES': 'breaking',
  Nouveautés: 'features',
  Performances: 'features',
  Corrections: 'fixes',
  'Retours arrière': 'fixes',
}

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)$/

function parts(version: string) {
  const match = VERSION.exec(version)
  return match ? match.slice(1).map(Number) : null
}

/** Whether `candidate` is a later version than `current`; false if either is not one. */
export function isNewerVersion(candidate: string, current: string) {
  const next = parts(candidate)
  const now = parts(current)
  if (!next || !now) return false
  for (let i = 0; i < 3; i++) {
    if (next[i] !== now[i]) return next[i]! > now[i]!
  }
  return false
}

/** One line of notes as a reader wants it: no commit or PR link, no scope. */
function readable(line: string) {
  // release-please appends the issues a commit closes.
  const closes = line.indexOf(', closes [')
  const text = (closes < 0 ? line : line.slice(0, closes))
    // Trailing references: ([#12](url)) ([abc1234](url)), or a bare (#12).
    .replace(/\(\[[^[\]]*\]\([^()]*\)\)/g, '')
    .replace(/\(#\d+\)/g, '')
    .replace(/\[([^[\]]*)\]\([^()]*\)/g, '$1')
    .replace(/\*\*[^*]*:\*\*/g, '')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  // A sentence gets its capital; a file name or an identifier stays as written.
  return /^\p{Ll}[\p{L}’']*(\s|$)/u.test(text) ? text.charAt(0).toUpperCase() + text.slice(1) : text
}

/** The versions of a CHANGELOG (or of a release's body), in the order written. */
export function parseReleaseNotes(markdown: string): ReleaseNotes[] {
  const releases: ReleaseNotes[] = []
  let release: ReleaseNotes | null = null
  let section: Section | null = null

  for (const raw of markdown.split('\n')) {
    const line = raw.trim()
    if (line.startsWith('## ')) {
      const version = /^## \[?(\d+\.\d+\.\d+)/.exec(line)?.[1]
      release = version
        ? {
            version,
            date: /\((\d{4}-\d{2}-\d{2})\)$/.exec(line)?.[1] ?? null,
            breaking: [],
            features: [],
            fixes: [],
          }
        : null
      section = null
      if (release) releases.push(release)
    } else if (line.startsWith('### ')) {
      section = SECTIONS[line.slice(4)] ?? null
    } else if (release && section && line.startsWith('* ')) {
      const text = readable(line.slice(2))
      if (text) release[section].push(text)
    }
  }
  return releases
}

/**
 * Whether to point someone to the notes of the running version: they have not opened
 * them, and were already a member when it came out (a newcomer has nothing to catch up).
 */
export function hasUnreadNotes({
  notes,
  seen,
  memberSince,
}: {
  notes: ReleaseNotes | null
  /** The last version whose notes were opened or dismissed. */
  seen: string | null
  /** ISO date. */
  memberSince: string
}) {
  if (!notes || notes.version === seen) return false
  if (notes.breaking.length + notes.features.length + notes.fixes.length === 0) return false
  return !notes.date || memberSince.slice(0, 10) <= notes.date
}
