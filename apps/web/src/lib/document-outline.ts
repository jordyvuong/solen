import type { OutlineItem } from './documents'

interface HeadingLike {
  id: string
  type: string
  props: object
  content?: unknown
}

/** The headings of a document, for the Plan beside it. */
export function outlineOf(blocks: readonly HeadingLike[]): OutlineItem[] {
  return blocks.flatMap((block) => {
    if (block.type !== 'heading') return []
    const text = (block.content as { type: string; text?: string }[])
      .map((part) => (part.type === 'text' ? (part.text ?? '') : ''))
      .join('')
      .trim()
    const level = Number((block.props as { level?: number }).level)
    return text ? [{ id: block.id, text, level }] : []
  })
}
