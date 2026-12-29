/**
 * Meeting minutes (comptes rendus; decisions in docs/adr/0009-comptes-rendus.md).
 * Pure functions: who writes, how a meeting moves from planned to done.
 */
import { canEditDocuments, type DocumentBlock } from './documents'
import type { OrgRole, ProjectRole } from './roles'

export const MEETING_STATUSES = ['planned', 'live', 'done'] as const
export type MeetingStatus = (typeof MEETING_STATUSES)[number]

export const ATTENDEE_STATUSES = ['invited', 'present', 'excused'] as const
export type AttendeeStatus = (typeof ATTENDEE_STATUSES)[number]

export const MEETING_TITLE_MAX = 200
export const MEETING_LOCATION_MAX = 200
export const AGENDA_ITEM_MAX = 200
export const DECISION_MAX = 500
export const ACTION_MAX = 300
/** Most agenda points, decisions or actions a meeting holds: far beyond a real meeting. */
export const MAX_MEETING_ITEMS = 50

type Access = { orgRole: OrgRole; projectRole: ProjectRole | null }

/** The notes start as one empty paragraph. */
export function minutesTemplate(): DocumentBlock[] {
  return [{ id: 'minutes-notes', type: 'paragraph', content: [], children: [] }]
}

/** Anyone who writes may start, finish or reopen a meeting at any time, early or late. */
export function canMoveMeeting(from: MeetingStatus, to: MeetingStatus): boolean {
  return from !== to
}

/**
 * Who writes in a meeting: the team and admins, as for every document. A meeting that
 * is over only changes in the hands of its author, the project manager or an admin.
 */
export function canEditMeeting(
  access: Access,
  meeting: { status: MeetingStatus; createdBy: string | null },
  userId: string,
): boolean {
  if (!canEditDocuments(access)) return false
  if (meeting.status !== 'done') return true
  return (
    access.orgRole === 'admin' ||
    access.projectRole === 'project_manager' ||
    meeting.createdBy === userId
  )
}

/** A started meeting nobody finished stops reading "En cours" after this long. */
export const LIVE_MEETING_HOURS = 8

/**
 * Where a meeting stands: someone starts it (the button, whenever the call really begins:
 * early, late, or not at all) and finishes it. Planned, it is `upcoming` until its hour,
 * then waits `due` to be started.
 */
export function meetingMoment(
  meeting: { status: MeetingStatus; startsAt: Date; startedAt?: Date | null },
  now: Date,
): 'upcoming' | 'due' | 'live' | 'overdue' | 'done' {
  if (meeting.status === 'done') return 'done'
  if (meeting.status === 'live') {
    // Nobody finished it: past a working day it is no longer "under way".
    const since = (meeting.startedAt ?? meeting.startsAt).getTime()
    return now.getTime() - since > LIVE_MEETING_HOURS * 3_600_000 ? 'overdue' : 'live'
  }
  return now < meeting.startsAt ? 'upcoming' : 'due'
}

/**
 * The meetings whose agenda can still take a point, the next one first: under way, or
 * planned and not over. A planned meeting left in the past is not the next one.
 */
export function meetingsToPrepare<
  T extends { status: MeetingStatus; startsAt: Date; endsAt: Date; startedAt: Date | null },
>(meetings: readonly T[], now: Date): T[] {
  return meetings
    .filter((meeting) =>
      meeting.status === 'planned' ? meeting.endsAt > now : meetingMoment(meeting, now) === 'live',
    )
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
}

/** Whole minutes since the meeting started (never negative). */
export function elapsedMinutes(startsAt: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - startsAt.getTime()) / 60_000))
}

/** How long a meeting lasts unless told otherwise. */
export const MEETING_MINUTES = 30

/** A meeting ends after it starts: without a later end, it lasts half an hour. */
export function meetingEnd(startsAt: Date, endsAt: Date | null): Date {
  return endsAt && endsAt > startsAt
    ? endsAt
    : new Date(startsAt.getTime() + MEETING_MINUTES * 60_000)
}

/** The blocks of the notes that stand for a decision or an action (`@repo/meeting-blocks`). */
export const MEETING_ITEM_BLOCKS = { decision: 'decision', action: 'action' } as const

export interface NoteItem {
  /** The id of the block in the notes: what ties the line to its row. */
  blockId: string
  kind: 'decision' | 'action'
  /** What is written, whitespace collapsed and cut to what the list allows. */
  text: string
}

/** The text of a block's inline content (links included). */
function inlineText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((part: { type?: string; text?: string; content?: unknown }) =>
      part.type === 'text' ? (part.text ?? '') : inlineText(part.content),
    )
    .join('')
}

/**
 * The decisions and actions written in the notes, in reading order. A line without text yet
 * is skipped, one too long is cut (the writer cannot be refused while typing).
 */
export function noteItemsOf(blocks: readonly DocumentBlock[]): NoteItem[] {
  const items: NoteItem[] = []
  const visit = (list: readonly DocumentBlock[]) => {
    for (const block of list) {
      const kind = Object.entries(MEETING_ITEM_BLOCKS).find(([, type]) => type === block.type)?.[0]
      if (kind === 'decision' || kind === 'action') {
        const text = inlineText((block as { content?: unknown }).content)
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, kind === 'decision' ? DECISION_MAX : ACTION_MAX)
        if (text) items.push({ blockId: block.id, kind, text })
      }
      if (block.children) visit(block.children)
    }
  }
  visit(blocks)
  return items
}

/** The rhythm of a series of meetings. */
export const MEETING_CADENCES = ['weekly', 'biweekly', 'monthly'] as const
export type MeetingCadence = (typeof MEETING_CADENCES)[number]

/** `count` steps of the rhythm after `from`, at the same local hour (summer time included). */
function step(from: Date, cadence: MeetingCadence, count: number): Date {
  const next = new Date(from)
  if (cadence === 'monthly') {
    // The same day of the month, or the last one when the month is shorter (31 → 28).
    next.setDate(1)
    next.setMonth(from.getMonth() + count)
    const last = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()
    next.setDate(Math.min(from.getDate(), last))
  } else {
    next.setDate(from.getDate() + count * (cadence === 'weekly' ? 7 : 14))
  }
  return next
}

/**
 * The date of the next meeting of a series: the first one of its rhythm after `from`
 * that has not gone by yet. Runs where the hour is local (the browser), not on the server.
 */
export function nextOccurrence(from: Date, cadence: MeetingCadence, now: Date = from): Date {
  let count = 1
  let next = step(from, cadence, count)
  while (next <= now) next = step(from, cadence, ++count)
  return next
}
