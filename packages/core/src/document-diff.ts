import type { DocumentBlock } from './documents'

/**
 * What changed between two states of a document (docs/adr/0008-documents.md, decision 13):
 * block by block, and word by word inside a block that was edited. Pure: the API computes
 * it, the page only draws it.
 */

export type BlockChange = 'same' | 'added' | 'removed' | 'changed'

export interface TextPart {
  kind: 'same' | 'added' | 'removed'
  text: string
}

export interface DiffBlock {
  change: BlockChange
  /** The block as it is now; as it was for a removed one. */
  block: DocumentBlock
  /** Nesting level, 0 at the root (children follow their parent in the list). */
  depth: number
  /** Heading the block sits under: the text itself for a heading. */
  section: string | null
  /** Words of an edited block (all `same` when only its formatting changed). */
  parts?: TextPart[]
}

export interface FileRef {
  /** Null once the file is erased: the name then stands for it. */
  fileId: string | null
  name: string
  version: number
}

export interface FileChange {
  kind: 'added' | 'removed' | 'replaced'
  name: string
  /** The version of a replaced file before and after. */
  from?: number
  to?: number
}

export interface DiffSummary {
  added: number
  changed: number
  removed: number
  files: number
  /** All the modifications: blocks and files. */
  total: number
}

export interface DocumentDiff {
  blocks: DiffBlock[]
  files: FileChange[]
  summary: DiffSummary
}

/** Words past which an edited block shows as removed then added, not word by word. */
const MAX_TOKENS = 1500

interface Flat {
  block: DocumentBlock
  depth: number
  text: string
  /** The block without its position: what two blocks must share to be the same. */
  signature: string
}

/** The plain text of inline content, a link's text included. */
function inlineText(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((part: unknown) => {
        if (typeof part === 'string') return part
        if (!part || typeof part !== 'object') return ''
        const {
          type,
          text,
          content: inner,
        } = part as {
          type?: string
          text?: string
          content?: unknown
        }
        if (type === 'text') return text ?? ''
        if (type === 'link') return inlineText(inner)
        return ''
      })
      .join('')
  }
  if (content && typeof content === 'object') {
    // A table: one line per row, cells apart.
    const rows = (content as { rows?: unknown }).rows
    if (Array.isArray(rows)) {
      return rows
        .map((row: unknown) => {
          const cells = (row as { cells?: unknown })?.cells
          if (!Array.isArray(cells)) return ''
          return cells
            .map((cell: unknown) =>
              inlineText(
                cell && typeof cell === 'object' && !Array.isArray(cell)
                  ? (cell as { content?: unknown }).content
                  : cell,
              ),
            )
            .join(' | ')
        })
        .join('\n')
    }
  }
  return ''
}

/** The same value whatever the order of the keys. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  return `{${Object.entries(value)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`)
    .join(',')}}`
}

/** A property left at its default is the same as one never written. */
const DEFAULT_PROPS: Record<string, unknown> = {
  textColor: 'default',
  backgroundColor: 'default',
  textAlignment: 'left',
}

function meaningfulProps(props: DocumentBlock['props']) {
  return Object.fromEntries(
    Object.entries(props ?? {}).filter(([key, value]) => DEFAULT_PROPS[key] !== value),
  )
}

/** The text of a block that is not text: what an image or a file shows of itself. */
function mediaText(block: DocumentBlock): string {
  const { name, caption, url } = (block.props ?? {}) as Record<string, unknown>
  const found = [name, caption, url].find((value) => typeof value === 'string' && value)
  return typeof found === 'string' ? found : ''
}

function flatten(blocks: readonly DocumentBlock[], depth = 0, out: Flat[] = []): Flat[] {
  for (const block of blocks) {
    const text = inlineText(block.content) || mediaText(block) || ''
    const props = canonical(meaningfulProps(block.props))
    // The empty paragraphs that space a page out, and the one BlockNote keeps at its end, are
    // not content: they would count as changes.
    const blank = block.type === 'paragraph' && text === ''
    if (!blank) {
      out.push({
        block,
        depth,
        text,
        signature: `${block.type}\u0000${props}\u0000${canonical(block.content ?? null)}`,
      })
    }
    if (block.children?.length) flatten(block.children, depth + 1, out)
  }
  return out
}

/** Words and the spaces between them, each its own token. */
function tokens(text: string): string[] {
  return text.match(/\s+|[^\s]+/g) ?? []
}

/** The words of two texts, kept, added or removed (longest common subsequence). */
export function diffWords(before: string, after: string): TextPart[] {
  if (before === after) return before ? [{ kind: 'same', text: before }] : []
  const a = tokens(before)
  const b = tokens(after)
  if (a.length > MAX_TOKENS || b.length > MAX_TOKENS) {
    return [
      ...(before ? [{ kind: 'removed' as const, text: before }] : []),
      ...(after ? [{ kind: 'added' as const, text: after }] : []),
    ]
  }
  // lcs[i][j]: length of the common run of a[i..] and b[j..].
  const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i]![j] =
        a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!)
    }
  }
  const parts: TextPart[] = []
  const push = (kind: TextPart['kind'], text: string) => {
    const last = parts[parts.length - 1]
    if (last?.kind === kind) last.text += text
    else parts.push({ kind, text })
  }
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      push('same', a[i]!)
      i++
      j++
    } else if (i < a.length && (j === b.length || lcs[i + 1]![j]! >= lcs[i]![j + 1]!)) {
      // On a tie the removal comes first: "six" then "sept", never the other way round.
      push('removed', a[i]!)
      i++
    } else {
      push('added', b[j]!)
      j++
    }
  }
  return parts
}

/** Documents of reference: which were added, taken off, or replaced by a newer version. */
export function diffFiles(before: readonly FileRef[], after: readonly FileRef[]): FileChange[] {
  const key = (file: FileRef) => file.fileId ?? `name:${file.name}`
  const was = new Map(before.map((file) => [key(file), file]))
  const is = new Map(after.map((file) => [key(file), file]))
  const changes: FileChange[] = []
  for (const file of after) {
    const old = was.get(key(file))
    if (!old) changes.push({ kind: 'added', name: file.name })
    else if (old.version !== file.version) {
      changes.push({ kind: 'replaced', name: file.name, from: old.version, to: file.version })
    }
  }
  for (const file of before) {
    if (!is.has(key(file))) changes.push({ kind: 'removed', name: file.name })
  }
  return changes
}

/**
 * The text of `after` read against `before`. Blocks are matched by their identifier (an
 * editor keeps it through every edit), then, for those that lost it, by being the same;
 * a block found in both but different is `changed`; the rest is `added` or `removed`.
 * A block that only moved is not a change.
 */
export function diffDocuments(
  before: readonly DocumentBlock[],
  after: readonly DocumentBlock[],
  files: { before: readonly FileRef[]; after: readonly FileRef[] } = { before: [], after: [] },
): DocumentDiff {
  const was = flatten(before)
  const is = flatten(after)

  // pairs: index in `was` -> index in `is`.
  const pairs = new Map<number, number>()
  const taken = new Set<number>()
  const isById = new Map<string, number>()
  is.forEach((flat, index) => {
    if (!isById.has(flat.block.id)) isById.set(flat.block.id, index)
  })
  was.forEach((flat, index) => {
    const found = isById.get(flat.block.id)
    if (found !== undefined && !taken.has(found)) {
      pairs.set(index, found)
      taken.add(found)
    }
  })
  // Blocks that lost their identifier (pasted, rebuilt): the same block, found by what it says.
  const unmatched = new Map<string, number[]>()
  is.forEach((flat, index) => {
    if (taken.has(index)) return
    unmatched.set(flat.signature, [...(unmatched.get(flat.signature) ?? []), index])
  })
  was.forEach((flat, index) => {
    if (pairs.has(index)) return
    const found = unmatched.get(flat.signature)?.shift()
    if (found !== undefined) {
      pairs.set(index, found)
      taken.add(found)
    }
  })

  // Removed blocks stay where they were: after the nearest block before them that survived.
  const removedAfter = new Map<number, number[]>()
  let anchor = -1
  was.forEach((_, index) => {
    const paired = pairs.get(index)
    if (paired !== undefined) anchor = paired
    else removedAfter.set(anchor, [...(removedAfter.get(anchor) ?? []), index])
  })
  const wasOf = new Map([...pairs].map(([from, to]) => [to, from]))

  const blocks: DiffBlock[] = []
  const draw = (flat: Flat, change: BlockChange, parts?: TextPart[]) =>
    blocks.push({
      change,
      block: flat.block,
      depth: flat.depth,
      section: null,
      ...(parts && { parts }),
    })
  for (const index of removedAfter.get(-1) ?? []) draw(was[index]!, 'removed')
  is.forEach((flat, index) => {
    const from = wasOf.get(index)
    if (from === undefined) draw(flat, 'added')
    else {
      const old = was[from]!
      if (old.signature === flat.signature) draw(flat, 'same')
      else draw(flat, 'changed', diffWords(old.text, flat.text))
    }
    for (const gone of removedAfter.get(index) ?? []) draw(was[gone]!, 'removed')
  })

  let section: string | null = null
  for (const entry of blocks) {
    if (entry.block.type === 'heading') {
      const text = inlineText(entry.block.content).trim()
      if (text) section = text
    }
    entry.section = section
  }

  const fileChanges = diffFiles(files.before, files.after)
  const count = (change: BlockChange) => blocks.filter((entry) => entry.change === change).length
  const summary = {
    added: count('added'),
    changed: count('changed'),
    removed: count('removed'),
    files: fileChanges.length,
    total: 0,
  }
  summary.total = summary.added + summary.changed + summary.removed + summary.files
  return { blocks, files: fileChanges, summary }
}

/** What a reader sees of a block, for a list of changes: its words, cut short. */
export function blockExcerpt(block: DocumentBlock, max = 90): string {
  const text = (inlineText(block.content) || mediaText(block) || '').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}
