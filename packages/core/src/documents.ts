/**
 * Project documents (cahier des charges, "Cahier des charges"; decisions in
 * docs/adr/0008-documents.md). Pure functions.
 *
 * A document is a list of blocks (BlockNote): the browser edits them, the server
 * only keeps them, after checking their shape and size.
 */
import type { OrgRole, ProjectRole } from './roles'

export const DOCUMENT_KINDS = ['spec', 'minutes', 'note'] as const
export type DocumentKind = (typeof DOCUMENT_KINDS)[number]

export const SPEC_TITLE = 'Cahier des charges'
export const DOCUMENT_TITLE_MAX = 200

/** Largest document accepted, as JSON (under the API's 1 MB body limit). A text page is a few tens of kilobytes. */
export const MAX_DOCUMENT_BYTES = 800 * 1024

/** How deep blocks may nest (lists in lists…): far beyond real use, short of a stack overflow. */
const MAX_BLOCK_DEPTH = 32

export interface DocumentBlock {
  id: string
  type: string
  props?: Record<string, unknown>
  content?: unknown
  children?: DocumentBlock[]
}

/** The sections of a specification (cahier des charges, "Sections types"), in order. */
export const SPEC_SECTIONS = [
  'Contexte',
  'Objectifs',
  'Périmètre',
  'Exigences',
  'Contraintes',
  'Livrables',
  'Critères d’acceptation',
] as const

/**
 * A cahier des charges started from a document received (a call for tenders, the client's
 * own): no sections to fill, the files are what counts; one line for what they leave out.
 */
export function blankSpec(): DocumentBlock[] {
  return [{ id: 'spec-blank', type: 'paragraph', content: [] }]
}

/**
 * The blocks a new specification starts with: each section is a heading and an
 * empty paragraph to write in. The ids are stable (`spec-<n>`) so two people
 * opening the empty page see the same blocks.
 */
export function specTemplate(): DocumentBlock[] {
  return SPEC_SECTIONS.flatMap((title, index) => [
    {
      id: `spec-${index}-title`,
      type: 'heading',
      props: { level: 2 },
      content: [{ type: 'text', text: title, styles: {} }],
      children: [],
    },
    { id: `spec-${index}-text`, type: 'paragraph', content: [], children: [] },
  ])
}

type Access = { orgRole: OrgRole; projectRole: ProjectRole | null }

/**
 * The team writes: project managers, approvers and contributors; an admin can
 * step in. Guests and the direction read.
 */
export function canEditDocuments(access: Access): boolean {
  return (
    access.orgRole === 'admin' ||
    access.projectRole === 'project_manager' ||
    access.projectRole === 'approver' ||
    access.projectRole === 'contributor'
  )
}

/**
 * Who reads: the team, the direction and admins. Guests only see the shared
 * deliverables (cahier des charges, "consulter les livrables partagés"), not the
 * working documents.
 */
export function canReadDocuments(access: Access): boolean {
  if (access.orgRole === 'admin' || access.orgRole === 'executive') return true
  return access.projectRole !== null && access.projectRole !== 'guest'
}

function validBlock(value: unknown, depth: number): boolean {
  if (depth > MAX_BLOCK_DEPTH || !value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  const block = value as Record<string, unknown>
  if (typeof block.id !== 'string' || block.id.length === 0 || block.id.length > 100) return false
  if (typeof block.type !== 'string' || block.type.length === 0 || block.type.length > 50) {
    return false
  }
  if (block.children === undefined) return true
  return (
    Array.isArray(block.children) && block.children.every((child) => validBlock(child, depth + 1))
  )
}

/** The shape of a document: a list of blocks that each carry an `id` and a `type`, nested at most 32 deep. */
export function isBlocks(value: unknown): value is DocumentBlock[] {
  return Array.isArray(value) && value.every((block) => validBlock(block, 1))
}

/** Size of a document once stored (UTF-8 bytes of its JSON). */
export function documentBytes(blocks: unknown): number {
  const json = JSON.stringify(blocks) ?? ''
  let bytes = 0
  for (const character of json) {
    const code = character.codePointAt(0)!
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
  }
  return bytes
}

/** Largest live (Yjs) state kept, history included: past it, the document is rebuilt from its blocks. */
export const MAX_DOCUMENT_STATE_BYTES = 4 * 1024 * 1024

/**
 * WebSocket close code: the server dropped its live copy (a change could not be saved,
 * or the history was compacted). The page must throw its own copy away and open again.
 */
export const DOCUMENT_RESET_CODE = 4409

/** Why: `rejected`, the last changes were lost; `compacted`, nothing was lost. */
export type DocumentResetReason = 'rejected' | 'compacted'

const PRESENCE_COLORS = [
  '#F59E0B',
  '#3B82F6',
  '#22C55E',
  '#EC4899',
  '#8B5CF6',
  '#14B8A6',
  '#EF4444',
  '#EAB308',
]

/** The color of a person's cursor and avatar: the same in every window. */
export function presenceColor(userId: string): string {
  let hash = 0
  for (const character of userId) hash = (hash * 31 + character.charCodeAt(0)) >>> 0
  return PRESENCE_COLORS[hash % PRESENCE_COLORS.length]!
}

/**
 * A validation of the cahier des charges (ADR 0008, decision 12): asked for on a photograph
 * of the text and of its documents of reference; approved, the photograph is version n.
 */
export const VERSION_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const
export type VersionStatus = (typeof VERSION_STATUSES)[number]

/** What a version photographs: the text, and which version of each file goes with it. */
export interface Photograph {
  content: readonly DocumentBlock[]
  files: readonly { fileId: string; version: number }[]
}

/** Something is written under the headings: sections alone are a blank form. */
function hasText(blocks: readonly DocumentBlock[]): boolean {
  return blocks.some((block) => {
    const { type, content, props, children } = block as DocumentBlock & {
      content?: unknown
      props?: { url?: unknown }
    }
    if (children && hasText(children)) return true
    if (type === 'heading') return false
    if (Array.isArray(content)) return content.length > 0
    return Boolean(content) || Boolean(props?.url)
  })
}

/** Nothing to judge: no text, no document of reference. */
export function isBlankPhotograph({ content, files }: Photograph) {
  return files.length === 0 && !hasText(content)
}

/** The same value whatever the order of the keys (the database does not keep it). */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  return `{${Object.entries(value)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`)
    .join(',')}}`
}

/** Nothing changed between two photographs: neither the text nor the files. */
export function samePhotograph(a: Photograph, b: Photograph) {
  const files = (photograph: Photograph) =>
    photograph.files
      .map((file) => `${file.fileId}:${file.version}`)
      .sort()
      .join(' ')
  return files(a) === files(b) && canonical(a.content) === canonical(b.content)
}
