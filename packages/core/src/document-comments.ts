/**
 * Comments on a project document (docs/adr/0008-documents.md, decision 14). Pure functions.
 *
 * A thread is anchored to a passage by two Yjs relative positions, which follow the text
 * as people edit around it; the passage as it was quoted is kept beside them, for when
 * it is gone. Nothing of a comment is written in the text: versions and comparisons never
 * see it.
 */
import { canEditDocuments, canReadDocuments } from './documents'
import type { OrgRole, ProjectRole } from './roles'

export const DOCUMENT_COMMENT_MAX = 2000
/** Longest passage quoted next to a comment. */
export const COMMENT_QUOTE_MAX = 300
/** Largest anchor stored, as JSON: a relative position is a few dozen bytes. */
const MAX_ANCHOR_BYTES = 600

/** The two ends of a commented passage: Yjs `RelativePosition`s, as their JSON. */
export interface CommentAnchor {
  from: Record<string, unknown>
  to: Record<string, unknown>
}

const POSITION_KEYS = new Set(['type', 'tname', 'item', 'assoc'])

function isPosition(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const keys = Object.keys(value)
  if (keys.length === 0 || keys.some((key) => !POSITION_KEYS.has(key))) return false
  const position = value as Record<string, unknown>
  const id = (part: unknown) =>
    part === null ||
    part === undefined ||
    (typeof part === 'object' &&
      !Array.isArray(part) &&
      Number.isSafeInteger((part as Record<string, unknown>).client) &&
      Number.isSafeInteger((part as Record<string, unknown>).clock))
  return (
    id(position.type) &&
    id(position.item) &&
    (position.tname === undefined ||
      position.tname === null ||
      (typeof position.tname === 'string' && position.tname.length <= 100)) &&
    (position.assoc === undefined || Number.isSafeInteger(position.assoc))
  )
}

/** The anchor a page sent, if it has the shape of one: nothing else is kept. */
export function parseAnchor(value: unknown): CommentAnchor | null {
  if (!value || typeof value !== 'object') return null
  const { from, to } = value as Record<string, unknown>
  if (!isPosition(from) || !isPosition(to)) return null
  const anchor = { from, to }
  return JSON.stringify(anchor).length <= MAX_ANCHOR_BYTES ? anchor : null
}

type Access = { orgRole: OrgRole; projectRole: ProjectRole | null }

/** Who comments: whoever writes the document. The direction reads the comments. */
export const canCommentDocuments = canEditDocuments
export const canReadComments = canReadDocuments

/**
 * Whether a project member can be named with `@`. On the cahier des charges guests
 * cannot (they do not see it); on a task they can (they follow their tasks).
 */
export function canBeMentioned(role: string, on: 'document' | 'task'): boolean {
  return on === 'task' || role !== 'guest'
}

/** A comment is edited by its author only. */
export function canEditComment(authorId: string | null, userId: string): boolean {
  return authorId !== null && authorId === userId
}

/** Deleted by its author, or by whoever runs the project. */
export function canDeleteComment(access: Access, authorId: string | null, userId: string): boolean {
  return (
    canEditComment(authorId, userId) ||
    access.orgRole === 'admin' ||
    access.projectRole === 'project_manager'
  )
}

export interface Mentionable {
  id: string
  name: string
}

/**
 * The people a comment mentions: `@` followed by a name from the team, as typed. The
 * longest names are tried first, so « Anne Martin » is not read as « Anne ».
 */
export function mentionsIn(body: string, people: Mentionable[]): string[] {
  const found = new Set<string>()
  const sorted = [...people].sort((a, b) => b.name.length - a.name.length)
  let rest = body
  for (const person of sorted) {
    const mark = `@${person.name}`
    let index = rest.indexOf(mark)
    while (index >= 0) {
      const after = rest.charAt(index + mark.length)
      const before = index === 0 ? '' : rest.charAt(index - 1)
      if (!/[\p{L}\p{N}_]/u.test(after) && !/[\p{L}\p{N}_]/u.test(before)) {
        found.add(person.id)
        // Blank it out so a shorter name inside it does not match again.
        rest = rest.slice(0, index) + ' '.repeat(mark.length) + rest.slice(index + mark.length)
      }
      index = rest.indexOf(mark, index + mark.length)
    }
  }
  return [...found]
}

/** The passage selected, trimmed to what a comment quotes. */
export function quoteOf(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length <= COMMENT_QUOTE_MAX ? flat : `${flat.slice(0, COMMENT_QUOTE_MAX - 1)}…`
}
