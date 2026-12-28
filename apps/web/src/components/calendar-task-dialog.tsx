import { TASK_TITLE_MAX } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import { DateField } from '@repo/ui/components/date-field'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { Field, FieldLabel } from '@repo/ui/components/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@repo/ui/components/select'
import { TextField } from '@repo/ui/components/text-field'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { ProjectMark } from '#components/project-mark'
import { api } from '#lib/api'
import type { CalendarData } from '#lib/calendar'
import { errorMessage } from '#lib/messages'
import { PROJECTS_KEY } from '#lib/projects'

const LAST_PROJECT = 'solen.calendar.project'

/**
 * A task created from the calendar, where no project is chosen yet: a title, the
 * project (the last one used) and the day. Its maker takes it if on the team.
 */
export function CalendarTaskDialog({
  day,
  ...props
}: {
  /** The day it falls due; null keeps the dialog closed. */
  day: string | null
  projects: CalendarData['projects']
  /** The project the calendar is narrowed to. */
  projectId?: string
  meId: string
  onClose: () => void
}) {
  // Each opening starts afresh, from the day it was opened on.
  return day ? <Form key={day} day={day} {...props} /> : null
}

function Form({
  day,
  projects,
  projectId,
  meId,
  onClose,
}: {
  day: string
  projects: CalendarData['projects']
  projectId?: string
  meId: string
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [title, setTitle] = useState('')
  const [dueDate, setDueDate] = useState(day)
  const [chosen, setChosen] = useState(() => {
    const wanted = [projectId, localStorage.getItem(LAST_PROJECT)]
    return (
      wanted.find((id) => projects.some((project) => project.id === id)) ?? projects[0]?.id ?? ''
    )
  })
  const project = projects.find((entry) => entry.id === chosen)

  const create = useMutation({
    mutationFn: () =>
      api<{ key: string }>(`/projects/${chosen}/tasks`, {
        method: 'POST',
        body: {
          title: title.trim(),
          dueDate,
          assigneeId: project?.member ? meId : undefined,
        },
      }),
    onSuccess: async ({ key }) => {
      localStorage.setItem(LAST_PROJECT, chosen)
      onClose()
      toast.success('Tâche créée', {
        description: `${key} · ${title.trim()}`,
        action: {
          label: 'Ouvrir',
          onClick: () =>
            void navigate({
              to: '/projets/$projectId/taches',
              params: { projectId: chosen },
              search: { tache: key },
            }),
        },
      })
      await queryClient.invalidateQueries({ queryKey: PROJECTS_KEY })
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    if (title.trim() && project) create.mutate()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nouvelle tâche</DialogTitle>
          <DialogDescription>Elle s’affiche dans le calendrier à son échéance.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <TextField
            label="Titre"
            autoFocus
            maxLength={TASK_TITLE_MAX}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <Field>
            <FieldLabel htmlFor="calendar-task-project">Projet</FieldLabel>
            <Select value={chosen} onValueChange={(value) => setChosen(String(value))}>
              <SelectTrigger id="calendar-task-project" className="w-full">
                <SelectValue>{project?.name}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {projects.map((entry) => (
                  <SelectItem key={entry.id} value={entry.id}>
                    <ProjectMark projectId={entry.id} name={entry.name} />
                    {entry.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <DateField
            label="Échéance"
            value={dueDate}
            onChange={(value) => setDueDate(value || day)}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" disabled={!title.trim() || !project || create.isPending}>
              Créer la tâche
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
