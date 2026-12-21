import { Button } from '@repo/ui/components/button'
import { Checkbox } from '@repo/ui/components/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { Assignee, Due } from '#components/meeting-sections'
import { UserAvatar } from '#components/user-avatar'
import { today, useActionEdit } from '#lib/meeting-actions'
import { meetingRequests, meetingsKey, type MeetingDetail } from '#lib/meetings'
import { errorMessage } from '#lib/messages'

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`

/**
 * What goes out, and to whom, before it goes (ADR 0009, point 8): the participants to tick
 * (project guests are named as such), the decisions and the actions left, what is still
 * loose (actions with nobody or no task). Finishing a meeting passes here; so does sending
 * the minutes again later. The notes never leave.
 */
export function MinutesDialog({
  projectId,
  detail,
  finishing,
  onClose,
  onFinish,
}: {
  projectId: string
  detail: MeetingDetail
  /** Finishing the meeting (it ends with this dialog), or only sending the minutes again. */
  finishing: boolean
  onClose: () => void
  onFinish: () => void
}) {
  const { meeting, attendees, decisions, people } = detail
  const requests = meetingRequests(projectId, meeting.id)
  const queryClient = useQueryClient()
  const [chosen, setChosen] = useState(() => new Set(attendees.map((a) => a.userId)))
  const { change, team } = useActionEdit(projectId, detail)
  const left = detail.actions.filter((action) => !action.done)
  /** Lines of the notes the server has not kept yet: they have no row to give a task to. */
  const saving = detail.actions.some((action) => action.id.startsWith('pending-'))
  const withoutOwner = left.filter((action) => !action.assigneeId).length
  const withoutTask = left.filter((action) => !action.task).length

  const makeTasks = useMutation({
    mutationFn: requests.makeAllTasks,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: meetingsKey(projectId) }),
    onError: (error) => toast.error(errorMessage(error)),
  })

  const send = useMutation({
    // Sent first: if the mails cannot leave, the meeting is not closed behind your back.
    mutationFn: () => requests.sendMinutes([...chosen]),
    onSuccess: ({ sent, failed }) => {
      if (finishing) onFinish()
      void queryClient.invalidateQueries({ queryKey: meetingsKey(projectId) })
      onClose()
      if (failed > 0) {
        toast.warning(
          `Compte rendu envoyé à ${sent}, pas à ${failed} : renvoyez-le à ces personnes.`,
        )
      } else {
        toast.success(`Compte rendu envoyé à ${plural(sent, 'personne', 'personnes')}`)
      }
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  const guests = attendees.filter(
    (a) => chosen.has(a.userId) && people.find((p) => p.id === a.userId)?.role === 'guest',
  )
  const count = chosen.size

  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{finishing ? 'Terminer la réunion' : 'Envoyer le compte rendu'}</DialogTitle>
          <DialogDescription>
            Les décisions et les actions partent par e-mail. Les notes restent dans Ariane.
          </DialogDescription>
        </DialogHeader>

        <section aria-label="Destinataires" className="flex flex-col gap-1">
          {attendees.map((attendee) => {
            const guest = people.find((p) => p.id === attendee.userId)?.role === 'guest'
            return (
              <label
                key={attendee.userId}
                className="flex cursor-pointer items-center gap-2.5 rounded-md px-1 py-1.5 text-sm hover:bg-foreground/5"
              >
                <Checkbox
                  checked={chosen.has(attendee.userId)}
                  onCheckedChange={(checked) =>
                    setChosen((current) => {
                      const next = new Set(current)
                      if (checked) next.add(attendee.userId)
                      else next.delete(attendee.userId)
                      return next
                    })
                  }
                />
                <UserAvatar name={attendee.name} image={attendee.image} size="sm" />
                <span className="flex-1 truncate">{attendee.name}</span>
                {guest ? (
                  <span className="text-xs text-muted-foreground">Invité du projet</span>
                ) : null}
              </label>
            )
          })}
        </section>

        <section
          aria-label="Contenu"
          className="flex max-h-64 flex-col gap-3 overflow-y-auto text-sm"
        >
          <div>
            <h3 className="mb-1 text-xs font-medium text-muted-foreground">
              {plural(decisions.length, 'décision', 'décisions')}
            </h3>
            <ul className="flex flex-col gap-1">
              {decisions.map((decision) => (
                <li key={decision.id}>{decision.body}</li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="mb-1 text-xs font-medium text-muted-foreground">
              {plural(left.length, 'action à faire', 'actions à faire')}
            </h3>
            <ul className="flex flex-col">
              {left.map((action) => {
                const locked = Boolean(action.task) || action.id.startsWith('pending-')
                const late = Boolean(action.dueDate) && action.dueDate! < today()
                return (
                  <li key={action.id} className="flex min-h-9 items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{action.body}</span>
                    <Assignee
                      action={action}
                      team={team}
                      disabled={locked}
                      onPick={(assigneeId) => change.mutate({ id: action.id, assigneeId })}
                    />
                    <Due
                      action={action}
                      late={late}
                      disabled={locked}
                      onChange={(dueDate) => change.mutate({ id: action.id, dueDate })}
                    />
                  </li>
                )
              })}
            </ul>
          </div>
        </section>

        {withoutOwner > 0 || (finishing && withoutTask > 0) ? (
          <div className="flex flex-col gap-1 text-sm text-warning">
            {withoutOwner > 0 ? (
              <p>
                {plural(withoutOwner, 'action n’a', 'actions n’ont')} pas de responsable : personne
                ne se sentira concerné.
              </p>
            ) : null}
            {finishing && withoutTask > 0 ? (
              <p>
                {plural(withoutTask, 'action n’est', 'actions ne sont')} pas encore{' '}
                {withoutTask > 1 ? 'des tâches' : 'une tâche'} du projet.{' '}
                <button
                  type="button"
                  className="underline underline-offset-4"
                  disabled={makeTasks.isPending || saving}
                  onClick={() => makeTasks.mutate()}
                >
                  Créer {withoutTask > 1 ? 'les tâches' : 'la tâche'}
                </button>
              </p>
            ) : null}
          </div>
        ) : null}

        {guests.length > 0 ? (
          <p className="text-sm text-muted-foreground">
            {guests.length === 1
              ? `${guests[0]!.name} est invité du projet`
              : `${guests.length} destinataires sont invités du projet`}{' '}
            : le message part hors de l’équipe, sans lien vers Ariane.
          </p>
        ) : null}

        <DialogFooter>
          {finishing ? (
            <Button
              variant="ghost"
              disabled={send.isPending}
              onClick={() => {
                onFinish()
                onClose()
              }}
            >
              Terminer sans envoyer
            </Button>
          ) : (
            <Button variant="ghost" onClick={onClose}>
              Annuler
            </Button>
          )}
          {finishing && count === 0 ? (
            <Button
              onClick={() => {
                onFinish()
                onClose()
              }}
            >
              Terminer
            </Button>
          ) : (
            <Button disabled={count === 0 || send.isPending} onClick={() => send.mutate()}>
              {finishing
                ? `Terminer et envoyer à ${count}`
                : `Envoyer à ${plural(count, 'personne', 'personnes')}`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
