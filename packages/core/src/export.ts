/**
 * The export of a project (docs/adr/0013-export-de-projet.md): one archive that can be
 * read without Solen. Pure functions.
 */
import type { DocumentBlock } from './documents'
import { MEETING_ITEM_BLOCKS } from './meetings'
import { canEditProject, type ProjectAccess } from './projects'

/**
 * The export holds everything at once (working documents, every folder, every comment):
 * only who manages the project takes it out, a closed project included.
 */
export function canExportProject(access: ProjectAccess): boolean {
  return canEditProject(access)
}

/** A value typed by someone, which a spreadsheet would otherwise run as a formula. */
const FORMULA = /^[=+\-@\t\r]/

function cell(value: string | number | null | undefined): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (typeof value === 'string' && FORMULA.test(text)) text = `'${text}`
  return /[";\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/**
 * A table a French spreadsheet opens as it is: semicolons, and a byte order mark so
 * that accents are read.
 */
export function toCsv(
  header: readonly string[],
  rows: readonly (readonly (string | number | null | undefined)[])[],
): string {
  return `\uFEFF${[header, ...rows].map((row) => row.map(cell).join(';')).join('\r\n')}\r\n`
}

const ITEM_PREFIX: Record<string, string> = {
  [MEETING_ITEM_BLOCKS.decision]: 'Décision : ',
  [MEETING_ITEM_BLOCKS.action]: 'Action : ',
}

/**
 * A document with only the usual blocks: the decisions and actions of a meeting's notes
 * become paragraphs that say what they are.
 */
export function plainBlocks(blocks: readonly DocumentBlock[]): DocumentBlock[] {
  return blocks.map((block) => {
    const children = block.children ? plainBlocks(block.children) : undefined
    const prefix = ITEM_PREFIX[block.type]
    if (!prefix) return { ...block, children }
    const content = Array.isArray(block.content) ? block.content : []
    return {
      id: block.id,
      type: 'paragraph',
      content: [{ type: 'text', text: prefix, styles: { bold: true } }, ...content],
      children,
    }
  })
}
