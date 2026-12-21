import { BlockNoteSchema, createBlockSpec } from '@blocknote/core'
import { MEETING_ITEM_BLOCKS } from '@repo/core'

const SVG = (paths: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`

// lucide "flag" and "list-checks": the marks the side panel gives decisions and actions.
const MARKS = {
  decision: SVG(
    '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/>',
  ),
  action: SVG(
    '<path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
  ),
} as const

export const MEETING_ITEM_LABEL = {
  decision: { name: 'Décision', hint: 'Ce qui a été décidé' },
  action: { name: 'Action', hint: 'Ce qui reste à faire' },
} as const

/**
 * A decision or an action written in a meeting's notes (ADR 0009, point 2): a line of the
 * notes with a mark. The server reads these blocks and keeps a row for each
 * (`apps/api/src/meeting-notes.ts`, same type names).
 */
const item = (kind: 'decision' | 'action') =>
  createBlockSpec(
    { type: MEETING_ITEM_BLOCKS[kind], propSchema: {}, content: 'inline' },
    {
      render: () => {
        const dom = document.createElement('div')
        dom.className = `meeting-note meeting-note-${kind}`
        const mark = document.createElement('span')
        mark.className = 'meeting-note-mark'
        mark.contentEditable = 'false'
        mark.innerHTML = MARKS[kind]
        const contentDOM = document.createElement('div')
        contentDOM.className = 'meeting-note-text'
        contentDOM.dataset.placeholder = MEETING_ITEM_LABEL[kind].hint
        dom.append(mark, contentDOM)
        return { dom, contentDOM }
      },
    },
  )()

/** The editor of every document: the usual blocks, plus the two of a meeting. */
export const documentSchema = BlockNoteSchema.create().extend({
  blockSpecs: {
    [MEETING_ITEM_BLOCKS.decision]: item('decision'),
    [MEETING_ITEM_BLOCKS.action]: item('action'),
  },
})
