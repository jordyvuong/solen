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
const MAX_BLOCK_DEPTH = 12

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

/** The shape of a document: a list of blocks that each carry an `id` and a `type`, nested at most 12 deep. */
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
