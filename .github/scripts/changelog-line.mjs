// The CHANGELOG is in French and read in the app: a pull request that appears in it
// gives its French line in its description (CONTRIBUTING.md). Run by the PR title workflow.
import { pathToFileURL } from 'node:url'

const BEGIN = 'BEGIN_COMMIT_OVERRIDE'
const END = 'END_COMMIT_OVERRIDE'
/** The types of release-please-config.json that show in the CHANGELOG. */
const LISTED = ['feat', 'fix', 'perf', 'revert']
const HEADER = /^(\w+)(\([^)]*\))?(!?):\s+\S/

/** What is wrong with the description, or null. */
export function checkChangelogLine(title, body = '') {
  const header = HEADER.exec(title)
  // A malformed title is the other check's business.
  if (!header) return null
  const [, type, , breaking] = header
  const begins = body.split(BEGIN).length - 1
  const ends = body.split(END).length - 1

  // A breaking change shows whatever its type.
  if (!LISTED.includes(type) && !breaking) {
    // release-please reads the block of any pull request, listed or not.
    return begins
      ? `Une PR « ${type}: » n’entre pas dans le CHANGELOG : retirez ${BEGIN} de la description, release-please le lirait.`
      : null
  }
  if (!begins && !ends) {
    return [
      'Il manque la ligne française du CHANGELOG. Ajoutez à la description :',
      '',
      BEGIN,
      `${type}${breaking}: ce que change cette PR, pour la personne qui utilise Solen`,
      END,
    ].join('\n')
  }
  // release-please takes the first pair: a marker quoted elsewhere would replace the line.
  if (begins !== 1 || ends !== 1 || body.indexOf(END) < body.indexOf(BEGIN)) {
    return `${BEGIN} puis ${END} doivent apparaître une fois chacun, même en exemple.`
  }

  const block = body.split(BEGIN)[1].split(END)[0].trim()
  const line = HEADER.exec(block.split('\n')[0].trim())
  if (!line || line[1] !== type) {
    return `La ligne doit commencer par « ${type}: », comme le titre.`
  }
  if (line[2]) return 'La ligne s’écrit sans portée : « feat: … », pas « feat(web): … ».'
  if (breaking && !line[3]) return `Une rupture garde son « ! » : « ${type}!: … ».`
  if (line[3] && !/^BREAKING CHANGE: \S/m.test(block)) {
    return 'Une rupture dit quoi faire : ajoutez « BREAKING CHANGE: … » après une ligne vide.'
  }
  return null
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const problem = checkChangelogLine(process.env.PR_TITLE ?? '', process.env.PR_BODY ?? '')
  if (problem) {
    console.error(problem)
    process.exit(1)
  }
}
