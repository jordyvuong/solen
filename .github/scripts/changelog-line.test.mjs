import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkChangelogLine } from './changelog-line.mjs'

const block = (content) =>
  `Résumé.\r\n\r\nBEGIN_COMMIT_OVERRIDE\r\n${content}\r\nEND_COMMIT_OVERRIDE\r\n`
const passes = (title, body) => assert.equal(checkChangelogLine(title, body), null)
const refuses = (title, body, reason) => assert.match(checkChangelogLine(title, body) ?? '', reason)

test('asks a listed pull request for its line', () => {
  passes('feat(web): add x', block('feat: ajoute x (#1)'))
  refuses('fix: y', 'Résumé.', /Il manque la ligne/)
  refuses('perf: y', '', /Il manque la ligne/)
  refuses('feat: x', block('fix: x'), /commencer par « feat: »/)
  refuses('feat: x', block(''), /commencer par/)
  refuses('feat: x', block('feat(web): x'), /sans portée/)
})

test('leaves the other types alone, unless they would slip into the CHANGELOG', () => {
  passes('chore: release v0.5.0', '## Notes')
  passes('docs: write', 'Résumé.')
  refuses('docs: write', block('feat: exemple'), /n’entre pas dans le CHANGELOG/)
})

test('refuses a marker written twice, or out of order', () => {
  refuses('feat: x', `BEGIN_COMMIT_OVERRIDE en exemple\n${block('feat: x')}`, /une fois chacun/)
  refuses('feat: x', 'END_COMMIT_OVERRIDE BEGIN_COMMIT_OVERRIDE', /une fois chacun/)
})

test('asks a breaking change for its mark and what to do', () => {
  passes('feat!: x', block('feat!: x\r\n\r\nBREAKING CHANGE: sauvegardez la base.'))
  passes('feat: x', block('feat!: x\n\nBREAKING CHANGE: sauvegardez la base.'))
  refuses('feat!: x', block('feat: x'), /garde son/)
  refuses('feat!: x', block('feat!: x'), /BREAKING CHANGE/)
  refuses('refactor!: x', '', /Il manque la ligne/)
})
