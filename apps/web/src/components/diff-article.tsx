import type { DiffBlock, DocumentBlock, TextPart } from '@repo/core'
import { cn } from '@repo/ui/lib/utils'
import type { ReactNode } from 'react'

/**
 * A text read against an earlier one: what was added in green, what was removed struck
 * through in red, edited blocks word by word. A read-only drawing of the blocks (not the
 * editor). Color is never the only sign: the marks are `ins` and `del`, a bar and a word
 * for screen readers stand with them.
 */

const ADDED = 'rounded-[3px] bg-success/15 px-0.5 text-success-soft no-underline'
const REMOVED =
  'rounded-[3px] bg-destructive/15 px-0.5 text-destructive-soft line-through decoration-destructive/60'

interface InlinePart {
  type?: string
  text?: string
  styles?: Record<string, boolean | undefined>
  content?: unknown
}

/** Inline content with its formatting. A link shows as underlined text: this page only reads. */
function Inline({ content }: { content: unknown }): ReactNode {
  if (!Array.isArray(content)) return null
  return content.map((part: InlinePart, index) => {
    if (part?.type === 'link') {
      return (
        <span key={index} className="underline underline-offset-4">
          <Inline content={part.content} />
        </span>
      )
    }
    if (part?.type !== 'text') return null
    const styles = part.styles ?? {}
    return (
      <span
        key={index}
        className={cn(
          styles.bold && 'font-semibold',
          styles.italic && 'italic',
          styles.underline && 'underline underline-offset-4',
          styles.strike && 'line-through',
          styles.code && 'rounded bg-muted px-1 font-mono text-[0.9em]',
        )}
      >
        {part.text}
      </span>
    )
  })
}

/** The words of an edited block: kept, added, removed. */
function Parts({ parts }: { parts: TextPart[] }) {
  return parts.map((part, index) =>
    part.kind === 'added' ? (
      <ins key={index} className={ADDED}>
        {part.text}
      </ins>
    ) : part.kind === 'removed' ? (
      <del key={index} className={REMOVED}>
        {part.text}
      </del>
    ) : (
      <span key={index}>{part.text}</span>
    ),
  )
}

/** The cells of a table block, as text. */
function rowsOf(block: DocumentBlock): string[][] {
  const rows = (block.content as { rows?: { cells?: unknown[] }[] } | undefined)?.rows
  if (!Array.isArray(rows)) return []
  const text = (cell: unknown): string => {
    const content =
      cell && typeof cell === 'object' && !Array.isArray(cell)
        ? (cell as { content?: unknown }).content
        : cell
    if (!Array.isArray(content)) return ''
    return content
      .map((part: InlinePart) => (part?.type === 'text' ? part.text : text(part?.content)))
      .join('')
  }
  return rows.map((row) => (row.cells ?? []).map(text))
}

const MEDIA: Record<string, string> = {
  image: 'Image',
  video: 'Vidéo',
  audio: 'Son',
  file: 'Fichier',
}

/** Blocks made of words: those drawn from `text`, the others from their own data. */
const TEXTUAL = new Set([
  'paragraph',
  'heading',
  'bulletListItem',
  'numberedListItem',
  'checkListItem',
  'quote',
  'codeBlock',
])

/** A block as the page shows it, its words being `text`. */
function Body({ block, number, text }: { block: DocumentBlock; number: number; text: ReactNode }) {
  const props = (block.props ?? {}) as Record<string, unknown>
  switch (block.type) {
    case 'heading': {
      const Tag = Number(props.level) >= 3 ? 'h3' : 'h2'
      return (
        <Tag
          className={cn(
            'mt-4 font-bold tracking-tight text-foreground',
            Number(props.level) === 1
              ? 'text-[28px]'
              : Number(props.level) >= 3
                ? 'text-base'
                : 'text-lg',
          )}
        >
          {text}
        </Tag>
      )
    }
    case 'bulletListItem':
    case 'numberedListItem':
    case 'checkListItem':
      return (
        <p className="flex gap-2">
          <span aria-hidden className="w-5 shrink-0 text-right text-muted-foreground">
            {block.type === 'bulletListItem'
              ? '•'
              : block.type === 'numberedListItem'
                ? `${number}.`
                : props.checked
                  ? '☑'
                  : '☐'}
          </span>
          <span className="min-w-0">{text}</span>
        </p>
      )
    case 'quote':
      return (
        <blockquote className="border-l-2 pl-3 text-muted-foreground italic">{text}</blockquote>
      )
    case 'codeBlock':
      return (
        <pre className="rounded-lg bg-muted p-3 font-mono text-[13px] whitespace-pre-wrap">
          {text}
        </pre>
      )
    case 'table':
      return (
        <table className="w-full border-collapse text-sm">
          <tbody>
            {rowsOf(block).map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td key={c} className="border px-2.5 py-1.5 align-top">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )
    case 'image':
    case 'video':
    case 'audio':
    case 'file': {
      const name = [props.name, props.caption, props.url].find((v) => typeof v === 'string' && v)
      return (
        <p className="rounded-lg border px-3 py-2 text-sm">
          <span className="text-muted-foreground">{MEDIA[block.type]} · </span>
          {typeof name === 'string' ? name : 'sans nom'}
        </p>
      )
    }
    default:
      return <p>{text}</p>
  }
}

/** The place of each numbered item among those before it at its level. */
function numbers(entries: DiffBlock[]) {
  const counters: number[] = []
  return entries.map((entry) => {
    counters.length = Math.min(counters.length, entry.depth + 1)
    if (entry.block.type !== 'numberedListItem') {
      counters[entry.depth] = 0
      return 0
    }
    // A removed item takes no number: the text now does not have it.
    if (entry.change === 'removed') return (counters[entry.depth] ?? 0) + 1
    counters[entry.depth] = (counters[entry.depth] ?? 0) + 1
    return counters[entry.depth]!
  })
}

const BAR: Record<DiffBlock['change'], string> = {
  same: 'border-transparent',
  added: 'border-success',
  removed: 'border-destructive',
  changed: 'border-warning',
}

const SAID: Record<DiffBlock['change'], string> = {
  same: '',
  added: 'Ajouté : ',
  removed: 'Retiré : ',
  changed: 'Modifié : ',
}

function Entry({ entry, number, index }: { entry: DiffBlock; number: number; index: number }) {
  const { block, change } = entry
  const words = <Inline content={block.content} />
  let text: ReactNode = words
  if (TEXTUAL.has(block.type)) {
    if (change === 'added') text = <ins className={ADDED}>{words}</ins>
    else if (change === 'removed') text = <del className={REMOVED}>{words}</del>
    else if (change === 'changed' && entry.parts) text = <Parts parts={entry.parts} />
  }
  return (
    <div
      data-change={change}
      data-diff-index={index}
      style={{ marginLeft: entry.depth * 24 }}
      className={cn(
        'scroll-mt-24 border-l-2 pl-3',
        BAR[change],
        change === 'removed' && 'opacity-80',
      )}
    >
      <span className="sr-only">{SAID[change]}</span>
      {change === 'changed' && !TEXTUAL.has(block.type) ? (
        // A table, an image: the change is told in words, not drawn cell by cell.
        <div className="flex flex-col gap-1.5">
          <p className="text-xs text-warning-soft">
            {block.type === 'table' ? 'Tableau modifié' : `${MEDIA[block.type] ?? 'Bloc'} modifié`}
          </p>
          <p className="font-mono text-[13px] whitespace-pre-wrap">
            <Parts parts={entry.parts ?? []} />
          </p>
        </div>
      ) : (
        <Body block={block} number={number} text={text} />
      )}
    </div>
  )
}

/**
 * Which blocks to draw: all of them, or the ones that changed with a block of context on
 * each side and the heading each sits under.
 */
function visible(blocks: DiffBlock[], all: boolean): boolean[] {
  if (all) return blocks.map(() => true)
  const keep = blocks.map(() => false)
  let heading = -1
  blocks.forEach((entry, index) => {
    if (entry.block.type === 'heading') heading = index
    if (entry.change === 'same') return
    keep[index] = true
    if (index > 0) keep[index - 1] = true
    if (index < blocks.length - 1) keep[index + 1] = true
    if (heading >= 0) keep[heading] = true
  })
  return keep
}

/** Every block in order; the unchanged ones fold into a line unless `all`. */
export function DiffArticle({ blocks, all }: { blocks: DiffBlock[]; all: boolean }) {
  const counts = numbers(blocks)
  const shown = visible(blocks, all)
  const items: ReactNode[] = []
  let hidden = 0
  const flush = (key: number) => {
    if (hidden === 0) return
    items.push(
      <p key={`gap-${key}`} className="py-1 text-xs text-subtle">
        ⋯ {hidden} {hidden > 1 ? 'blocs inchangés' : 'bloc inchangé'}
      </p>,
    )
    hidden = 0
  }
  blocks.forEach((entry, index) => {
    if (!shown[index]) {
      hidden++
      return
    }
    flush(index)
    items.push(<Entry key={index} entry={entry} number={counts[index]!} index={index} />)
  })
  flush(blocks.length)
  return <div className="flex flex-col gap-3 text-[15px] leading-7 text-foreground/90">{items}</div>
}
