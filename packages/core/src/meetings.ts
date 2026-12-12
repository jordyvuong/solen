/**
 * Meeting minutes (comptes rendus; decisions in docs/adr/0009-comptes-rendus.md).
 * Pure functions: who writes, how a meeting moves from planned to done.
 */
import { canEditDocuments, type DocumentBlock } from './documents'
import type { OrgRole, ProjectRole } from './roles'

export const MEETING_STATUSES = ['planned', 'done'] as const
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

/** A meeting is over once someone says so, and may be reopened. */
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

/**
 * Where a meeting stands: nobody starts it (calls happen elsewhere), its hours say it.
 * Past its end and not closed, it waits to be.
 */
export function meetingMoment(
  meeting: { status: MeetingStatus; startsAt: Date; endsAt: Date },
  now: Date,
): 'upcoming' | 'live' | 'past' | 'done' {
  if (meeting.status === 'done') return 'done'
  if (now < meeting.startsAt) return 'upcoming'
  return now < meeting.endsAt ? 'live' : 'past'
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
