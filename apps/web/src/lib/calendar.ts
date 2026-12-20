import { localDay, type MeetingStatus, type ProjectIcon, type TaskStatus } from '@repo/core'
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from './api'
import { errorMessage } from './messages'
import { PROJECTS_KEY } from './projects'

// Shapes of /api/projects/calendar (apps/api/src/routes/calendar.ts).

export interface CalendarData {
  projects: {
    id: string
    name: string
    icon: ProjectIcon
    endDate: string | null
    /** The caller is on its team (or its guest). */
    member: boolean
    canEditTasks: boolean
    canEditMeetings: boolean
  }[]
  tasks: {
    id: string
    key: string
    projectId: string
    title: string
    status: TaskStatus
    dueDate: string
    assigneeId: string | null
  }[]
  phases: { id: string; projectId: string; name: string; position: number; endDate: string }[]
  meetings: {
    id: string
    projectId: string
    title: string
    startsAt: string
    endsAt: string
    status: MeetingStatus
    attending: boolean
  }[]
}

/** Under the projects' key: a project change (realtime.ts) refreshes it too. */
export const calendarKey = [...PROJECTS_KEY, 'calendar'] as const

export const calendarQuery = queryOptions({
  queryKey: calendarKey,
  queryFn: () => api<CalendarData>('/projects/calendar'),
})

/** A change made from the calendar: on screen at once, back with the reason if refused. */
export function useCalendarChange() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (change: {
      apply: (data: CalendarData) => CalendarData
      request: () => Promise<unknown>
    }) => change.request(),
    onMutate: async (change) => {
      await queryClient.cancelQueries({ queryKey: calendarKey })
      const before = queryClient.getQueryData(calendarQuery.queryKey)
      queryClient.setQueryData(calendarQuery.queryKey, (data) => (data ? change.apply(data) : data))
      return { before }
    },
    onError: (error, _change, context) => {
      if (context?.before) queryClient.setQueryData(calendarQuery.queryKey, context.before)
      toast.error(errorMessage(error))
    },
    // Boards, lists and meetings of the projects too.
    onSettled: () => queryClient.invalidateQueries({ queryKey: PROJECTS_KEY }),
  })
}

/** The calendar's day, as the URL keeps it: nothing for today. */
export const anchorParam = (anchor: string) =>
  anchor === localDay(new Date()) ? undefined : anchor
