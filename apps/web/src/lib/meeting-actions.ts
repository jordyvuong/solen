import { meetingRequests, useMeetingChange, type MeetingDetail } from './meetings'

export const today = () => new Date().toISOString().slice(0, 10)

/** Who and when of an action, changed from the summary or from the review before sending. */
export function useActionEdit(projectId: string, detail: MeetingDetail) {
  const { meeting, people } = detail
  const requests = meetingRequests(projectId, meeting.id)
  const team = people.filter((person) => person.role !== 'guest')
  const change = useMeetingChange(
    projectId,
    meeting.id,
    ({ id, ...body }: { id: string } & Record<string, unknown>) =>
      requests.change('actions', id, body),
    (d, { id, ...body }) => ({
      ...d,
      actions: d.actions.map((a) => {
        if (a.id !== id) return a
        const assignee =
          'assigneeId' in body ? (team.find((p) => p.id === body.assigneeId) ?? null) : undefined
        return {
          ...a,
          ...(typeof body.done === 'boolean' && { done: body.done }),
          ...('dueDate' in body && { dueDate: body.dueDate as string | null }),
          ...(assignee !== undefined && {
            assigneeId: assignee?.id ?? null,
            assigneeName: assignee?.name ?? null,
            assigneeImage: assignee?.image ?? null,
          }),
        }
      }),
    }),
  )
  return { change, team }
}
