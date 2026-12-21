import { BlockNoteSchema, createBlockSpec } from '@blocknote/core'
import {
  MAX_MEETING_ITEMS,
  MEETING_ITEM_BLOCKS,
  noteItemsOf,
  type DocumentBlock,
  type NoteItem,
} from '@repo/core'
import { schema, type Database } from '@repo/db'
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm'

/**
 * The block types of a meeting's notes the server must know to read and rewrite them
 * (`yDocToBlocks`, `blocksToYDoc`). Same names and shape as the page's blocks
 * (`apps/web/src/lib/meeting-schema.ts`); the server never draws them.
 */
const item = (type: string) =>
  createBlockSpec(
    { type, propSchema: {}, content: 'inline' },
    {
      render: () => {
        throw new Error('the server does not draw blocks')
      },
    },
  )

export const meetingNotesSchema = BlockNoteSchema.create().extend({
  blockSpecs: {
    [MEETING_ITEM_BLOCKS.decision]: item(MEETING_ITEM_BLOCKS.decision)(),
    [MEETING_ITEM_BLOCKS.action]: item(MEETING_ITEM_BLOCKS.action)(),
  },
})

/**
 * Keeps the decision and action rows of a meeting in step with its notes (ADR 0009,
 * point 2): a block that appears makes a row, a block that is edited rewrites it, a block
 * that goes takes its row away. Rows typed in the side panel (no block) are left alone.
 * Returns whether anything changed.
 */
export async function syncNoteItems(
  db: Database,
  documentId: string,
  blocks: readonly DocumentBlock[],
  userId: string | null,
) {
  const [meeting] = await db
    .select({
      id: schema.meeting.id,
      organizationId: schema.meeting.organizationId,
      projectId: schema.meeting.projectId,
    })
    .from(schema.meeting)
    .where(eq(schema.meeting.documentId, documentId))
    .limit(1)
  if (!meeting) return null
  const items = noteItemsOf(blocks)
  let changed = false
  await db.transaction(async (tx) => {
    for (const kind of ['decision', 'action'] as const) {
      const table = kind === 'decision' ? schema.meetingDecision : schema.meetingAction
      const wanted = items.filter((entry) => entry.kind === kind)
      const rows = await tx
        .select({ id: table.id, blockId: table.blockId, body: table.body })
        .from(table)
        .where(and(eq(table.meetingId, meeting.id), isNotNull(table.blockId)))
      const byBlock = new Map(rows.map((row) => [row.blockId, row]))
      const gone = rows.filter((row) => !wanted.some((entry) => entry.blockId === row.blockId))
      if (gone.length > 0) {
        await tx.delete(table).where(
          inArray(
            table.id,
            gone.map((row) => row.id),
          ),
        )
        changed = true
      }
      const fresh: NoteItem[] = []
      for (const entry of wanted) {
        const row = byBlock.get(entry.blockId)
        if (!row) fresh.push(entry)
        else if (row.body !== entry.text) {
          await tx.update(table).set({ body: entry.text }).where(eq(table.id, row.id))
          changed = true
        }
      }
      if (fresh.length === 0) continue
      const [{ n = 0, last = -1 } = {}] = await tx
        .select({
          n: sql<number>`count(*)::int`,
          last: sql<number>`coalesce(max(${table.position}), -1)::int`,
        })
        .from(table)
        .where(eq(table.meetingId, meeting.id))
      const room = Math.max(0, MAX_MEETING_ITEMS - n)
      const added = fresh.slice(0, room)
      if (added.length === 0) continue
      await tx.insert(table).values(
        added.map((entry, index) => ({
          organizationId: meeting.organizationId,
          projectId: meeting.projectId,
          meetingId: meeting.id,
          position: last + 1 + index,
          body: entry.text,
          blockId: entry.blockId,
          ...(kind === 'decision' ? { authorId: userId } : {}),
        })),
      )
      changed = true
    }
  })
  return changed ? meeting : null
}
