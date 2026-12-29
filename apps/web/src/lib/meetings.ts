import {
  elapsedMinutes,
  meetingMoment,
  type AttendeeStatus,
  type MeetingCadence,
  type MeetingStatus,
  type ProjectRole,
} from '@repo/core'
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from './api'
import { errorMessage } from './messages'
import { PROJECTS_KEY } from './projects'

// Shapes of /api/projects/:id/meetings (apps/api/src/routes/meetings.ts).

export interface MeetingSummary {
  id: string
  title: string
  startsAt: string
  endsAt: string
  status: MeetingStatus
  /** When someone pressed Start. */
  startedAt: string | null
  agenda: number
  decisions: number
  actions: number
}

export interface Attendee {
  userId: string
  status: AttendeeStatus
  name: string
  image: string | null
}

export interface AgendaItem {
  id: string
  title: string
  presenterId: string | null
  presenterName: string | null
  done: boolean
  /** The Slack message it was kept from. */
  source: { permalink: string; channelName: string; authorName: string | null } | null
}

export interface Decision {
  id: string
  /** The block of the notes it is written in; none when typed in the panel. */
  blockId: string | null
  body: string
  authorId: string | null
  authorName: string | null
}

export interface MeetingAction {
  id: string
  blockId: string | null
  body: string
  assigneeId: string | null
  assigneeName: string | null
  assigneeImage: string | null
  dueDate: string | null
  done: boolean
  /** The task that stands for the action, once created. */
  task: { id: string; key: string; status: string } | null
}

/** An action an earlier meeting of the series left undone. */
export interface CarriedAction extends MeetingAction {
  from: { id: string; title: string; startsAt: string }
}

export interface MeetingPerson {
  id: string
  name: string
  image: string | null
  role: ProjectRole
}

export interface MeetingDetail {
  meeting: {
    id: string
    documentId: string
    title: string
    startsAt: string
    endsAt: string
    location: string | null
    status: MeetingStatus
    startedAt: string | null
    finishedAt: string | null
    /** When the minutes last went out by e-mail. */
    minutesSentAt: string | null
    createdBy: string | null
  }
  /** The rhythm, if the meeting comes back. */
  series: { cadence: MeetingCadence } | null
  /** The meeting that follows in its series, once prepared. */
  next: { id: string } | null
  /** Undone actions of the earlier meetings of the series, read live. */
  carried: CarriedAction[]
  /** The members of the project: who may be asked, or given an action. */
  people: MeetingPerson[]
  attendees: Attendee[]
  agenda: AgendaItem[]
  decisions: Decision[]
  actions: MeetingAction[]
  canEdit: boolean
  /** May prepare the next meeting, even when this one is over. */
  canPlan: boolean
  /** Where the minutes go in Slack; null when it is not connected. */
  slack: {
    /** The channel the minutes go to unless another is chosen. */
    proposed: { id: string; name: string } | null
    publication: { channelName: string; state: 'pending' | 'published' | 'failed' } | null
    /** May choose another channel than the proposed one. */
    canChoose: boolean
  } | null
}

export const CADENCE_LABEL: Record<MeetingCadence, string> = {
  weekly: 'Chaque semaine',
  biweekly: 'Tous les 15 jours',
  monthly: 'Chaque mois',
}

/** Under the project's key: a project change (realtime.ts) refreshes the meetings too. */
export const meetingsKey = (projectId: string) => [...PROJECTS_KEY, projectId, 'meetings'] as const

export const meetingsQuery = (projectId: string) =>
  queryOptions({
    queryKey: meetingsKey(projectId),
    queryFn: () =>
      api<{ meetings: MeetingSummary[]; canEdit: boolean }>(`/projects/${projectId}/meetings`),
  })

export const meetingQuery = (projectId: string, meetingId: string) =>
  queryOptions({
    queryKey: [...meetingsKey(projectId), meetingId],
    queryFn: () => api<MeetingDetail>(`/projects/${projectId}/meetings/${meetingId}`),
    // The worker posts to Slack and says nothing on the socket: read again until it has.
    refetchInterval: (query) =>
      query.state.data?.slack?.publication?.state === 'pending' ? 3000 : false,
  })

export interface ProjectDecision {
  id: string
  body: string
  authorName: string | null
  authorImage: string | null
  createdAt: string
  /** None for a decision kept from Slack: `source` says where it was said. */
  meeting: { id: string; title: string; startsAt: string; participants: number } | null
  source: {
    channelName: string
    authorName: string | null
    text: string
    permalink: string
  } | null
}

export const decisionsQuery = (projectId: string) =>
  queryOptions({
    queryKey: [...meetingsKey(projectId), 'decisions'],
    queryFn: () =>
      api<{ canEdit: boolean; decisions: ProjectDecision[] }>(`/projects/${projectId}/decisions`),
  })

/** The link of a meeting, copied: it opens the minutes (the decisions point to it). */
export async function copyMeetingLink(projectId: string, meetingId: string) {
  const url = `${window.location.origin}/projets/${projectId}/comptes-rendus?reunion=${meetingId}`
  try {
    await navigator.clipboard.writeText(url)
    toast.success('Lien copié')
  } catch {
    toast.error('Le lien n’a pas pu être copié.')
  }
}

/** Lower case and no accents: "decision" finds "décision". */
export const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

export interface NewMeeting {
  title: string
  startsAt: string
  location: string | null
}

export async function createMeeting(projectId: string, meeting: NewMeeting) {
  return api<{ id: string }>(`/projects/${projectId}/meetings`, {
    method: 'POST',
    body: meeting,
  })
}

/**
 * A change to an open meeting, shown at once and undone with its reason if the API
 * refuses; the meeting is read again afterwards. `patch` says what the page shows
 * meanwhile (nothing: it waits for the API).
 */
export function useMeetingChange<V = void>(
  projectId: string,
  meetingId: string,
  request: (value: V) => Promise<unknown>,
  patch?: (detail: MeetingDetail, value: V) => MeetingDetail,
) {
  const queryClient = useQueryClient()
  const key = [...meetingsKey(projectId), meetingId]
  return useMutation({
    mutationFn: request,
    onMutate: async (value: V) => {
      await queryClient.cancelQueries({ queryKey: key })
      const before = queryClient.getQueryData<MeetingDetail>(key)
      if (before && patch) queryClient.setQueryData(key, patch(before, value))
      return { before }
    },
    onError: (error, _value, context) => {
      if (context?.before) queryClient.setQueryData(key, context.before)
      toast.error(errorMessage(error))
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: meetingsKey(projectId) })
      // Tasks made from actions show on the board.
      void queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY, projectId, 'tasks'] })
    },
  })
}

/** Moves a meeting in the calendar: at once on screen, back with the reason if refused. */
export function useMoveMeeting(projectId: string) {
  const queryClient = useQueryClient()
  const key = meetingsQuery(projectId).queryKey
  return useMutation({
    mutationFn: ({ id, startsAt, endsAt }: { id: string; startsAt: string; endsAt: string }) =>
      api(base(projectId, id), { method: 'PATCH', body: { startsAt, endsAt } }),
    onMutate: async ({ id, startsAt, endsAt }) => {
      await queryClient.cancelQueries({ queryKey: key })
      const before = queryClient.getQueryData(key)
      queryClient.setQueryData(key, (current) =>
        current
          ? {
              ...current,
              meetings: current.meetings.map((m) => (m.id === id ? { ...m, startsAt, endsAt } : m)),
            }
          : current,
      )
      return { before }
    },
    onError: (error, _value, context) => {
      if (context?.before) queryClient.setQueryData(key, context.before)
      toast.error(errorMessage(error))
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: meetingsKey(projectId) }),
  })
}

const base = (projectId: string, meetingId: string) =>
  `/projects/${projectId}/meetings/${meetingId}`

export const meetingRequests = (projectId: string, meetingId: string) => ({
  update: (body: Partial<NewMeeting> & { endsAt?: string | null }) =>
    api(base(projectId, meetingId), { method: 'PATCH', body }),
  remove: () => api(base(projectId, meetingId), { method: 'DELETE' }),
  restore: () => api(`${base(projectId, meetingId)}/restore`, { method: 'POST' }),
  status: (status: MeetingStatus, options: { send?: boolean } = {}) =>
    api(`${base(projectId, meetingId)}/status`, {
      method: 'POST',
      body: {
        status,
        ...(options.send
          ? { send: true, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }
          : {}),
      },
    }),
  attendees: (attendees: { userId: string; status: AttendeeStatus }[]) =>
    api(`${base(projectId, meetingId)}/attendees`, { method: 'PUT', body: { attendees } }),
  add: (list: 'agenda' | 'decisions' | 'actions', body: Record<string, unknown>) =>
    api<{ id: string }>(`${base(projectId, meetingId)}/${list}`, { method: 'POST', body }),
  change: (list: 'agenda' | 'decisions' | 'actions', id: string, body: Record<string, unknown>) =>
    api(`${base(projectId, meetingId)}/${list}/${id}`, { method: 'PATCH', body }),
  drop: (list: 'agenda' | 'decisions' | 'actions', id: string) =>
    api(`${base(projectId, meetingId)}/${list}/${id}`, { method: 'DELETE' }),
  /** The next meeting of the series (made on the first call); the hour is computed here, locally. */
  prepareNext: (body: { startsAt: string; endsAt: string; cadence: MeetingCadence }) =>
    api<{ id: string }>(`${base(projectId, meetingId)}/next`, { method: 'POST', body }),
  /** Ticks an action of this meeting from a later one, whatever the state of this meeting. */
  setDone: (actionId: string, done: boolean) =>
    api(`${base(projectId, meetingId)}/actions/${actionId}/done`, {
      method: 'PUT',
      body: { done },
    }),
  makeTask: (actionId: string) =>
    api(`${base(projectId, meetingId)}/actions/${actionId}/task`, { method: 'POST' }),
  /**
   * Mails the minutes to these participants, publishes them to a Slack channel, or both,
   * any number of times; says how many mails left and how Slack took it.
   */
  sendMinutes: (userIds: string[], slackChannelId?: string) =>
    api<{ sent: number; failed: number; slack?: 'queued' | 'failed' }>(
      `${base(projectId, meetingId)}/minutes`,
      {
        method: 'POST',
        body: {
          userIds,
          slackChannelId,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      },
    ),
  makeAllTasks: () => api(`${base(projectId, meetingId)}/actions/tasks`, { method: 'POST' }),
})

// --- What the list and the page show of a date.

const dayFormat = new Intl.DateTimeFormat('fr-FR', { day: '2-digit' })
const monthFormat = new Intl.DateTimeFormat('fr-FR', { month: 'short' })
const longFormat = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})
const timeFormat = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })

export const dayOf = (iso: string) => dayFormat.format(new Date(iso))
export const monthOf = (iso: string) => monthFormat.format(new Date(iso)).replace('.', '')
export const timeOf = (iso: string) => timeFormat.format(new Date(iso))

/** "Mercredi 3 décembre · 10:00 – 10:30". */
export function whenLabel(startsAt: string, endsAt: string) {
  const text = longFormat.format(new Date(startsAt))
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} · ${timeOf(startsAt)} – ${timeOf(endsAt)}`
}

/** The start of the week (Monday, local time) that holds `date`. */
function weekStart(date: Date) {
  const start = new Date(date)
  start.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
  return start
}

export type MeetingGroup = 'upcoming' | 'week' | 'older'
export const GROUP_LABEL: Record<MeetingGroup, string> = {
  upcoming: 'À venir',
  week: 'Cette semaine',
  older: 'Plus ancien',
}

/** Within the week: this week; later: to come; before: older. */
export function groupOf(meeting: MeetingSummary, now: Date): MeetingGroup {
  const start = weekStart(now)
  const end = new Date(start)
  end.setDate(end.getDate() + 7)
  const startsAt = new Date(meeting.startsAt)
  if (startsAt >= end) return 'upcoming'
  if (startsAt >= start) return 'week'
  return 'older'
}

export const momentOf = (
  meeting: { status: MeetingStatus; startsAt: string; startedAt?: string | null },
  now: Date,
) =>
  meetingMoment(
    {
      status: meeting.status,
      startsAt: new Date(meeting.startsAt),
      startedAt: meeting.startedAt ? new Date(meeting.startedAt) : null,
    },
    now,
  )

/** Minutes since someone pressed Start (the planned hour when the start was not recorded). */
export const runningMinutes = (
  meeting: { startedAt: string | null; startsAt: string },
  now: Date,
) => elapsedMinutes(new Date(meeting.startedAt ?? meeting.startsAt), now)

/** What a meeting says of itself in the list. */
export function summaryOf(meeting: MeetingSummary, now: Date) {
  const moment = momentOf(meeting, now)
  if (moment === 'live') {
    return `En cours · ${runningMinutes(meeting, now)} min`
  }
  if (moment === 'overdue') return 'À terminer'
  if (moment === 'due') return 'À démarrer'
  const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`
  if (moment === 'upcoming') {
    return `${timeOf(meeting.startsAt)} · ${meeting.agenda > 0 ? 'ordre du jour prêt' : 'à préparer'}`
  }
  const parts = [
    meeting.decisions > 0 ? plural(meeting.decisions, 'décision', 'décisions') : null,
    meeting.actions > 0 ? plural(meeting.actions, 'action', 'actions') : null,
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(' · ') : 'Terminée'
}

/** Date and time as the API wants them: an ISO instant from a day and a time typed locally. */
export function instantOf(day: string, time: string) {
  return new Date(`${day}T${time}:00`).toISOString()
}

/** "jeu. 10 déc. · 10:00": where the next meeting would fall. */
export function shortWhen(date: Date) {
  const day = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(date)
  return `${day} · ${timeFormat.format(date)}`
}
