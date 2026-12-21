import type { NoteItem } from '@repo/core'
import type { MeetingDetail } from './meetings'

export const temporary = () => `pending-${crypto.randomUUID()}`

/** Asks the notes of the open meeting for a new line of this kind (keys D and A). */
export const ADD_LINE_EVENT = 'meeting:add-line'
export const addNoteLine = (kind: 'decision' | 'action') =>
  window.dispatchEvent(new CustomEvent(ADD_LINE_EVENT, { detail: kind }))

/**
 * The panel as the notes say it, before the server has saved them: a decision or an
 * action written in the notes shows at once (without its controls until its row exists),
 * its text follows what is typed, and one whose block is gone goes.
 */
export function withNoteItems(detail: MeetingDetail, live: NoteItem[] | null): MeetingDetail {
  if (!live) return detail
  const blocks = new Set(live.map((entry) => entry.blockId))
  const text = new Map(live.map((entry) => [entry.blockId, entry.text]))
  const rows = <T extends { id: string; blockId: string | null; body: string }>(list: T[]) =>
    list
      .filter((row) => !row.blockId || blocks.has(row.blockId))
      .map((row) => (row.blockId ? { ...row, body: text.get(row.blockId) ?? row.body } : row))
  const known = new Set(
    [...detail.decisions, ...detail.actions].flatMap((row) => (row.blockId ? [row.blockId] : [])),
  )
  const fresh = live.filter((entry) => !known.has(entry.blockId))
  return {
    ...detail,
    decisions: [
      ...rows(detail.decisions),
      ...fresh
        .filter((entry) => entry.kind === 'decision')
        .map((entry) => ({
          id: `pending-${entry.blockId}`,
          blockId: entry.blockId,
          body: entry.text,
          authorId: null,
          authorName: null,
        })),
    ],
    actions: [
      ...rows(detail.actions),
      ...fresh
        .filter((entry) => entry.kind === 'action')
        .map((entry) => ({
          id: `pending-${entry.blockId}`,
          blockId: entry.blockId,
          body: entry.text,
          assigneeId: null,
          assigneeName: null,
          assigneeImage: null,
          dueDate: null,
          done: false,
          task: null,
        })),
    ],
  }
}
