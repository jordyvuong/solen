import { UNDO_CREATION_MS } from '@repo/core'
import { Kbd } from '@repo/ui/components/kbd'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'
import { api } from '#lib/api'
import { errorMessage } from '#lib/messages'
import { PROJECTS_KEY, type Project } from '#lib/projects'

/** How long the toast stays: long enough to change one's mind, well within UNDO_CREATION_MS. */
const TOAST_MS = 10_000

/**
 * "Projet créé" toast (CreationFin mockup), with "Annuler" and Ctrl Z while it
 * shows: undoing deletes the project (DELETE /api/projects/:id, author only, for
 * UNDO_CREATION_MS) and goes back home.
 */
export function useUndoCreation() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  return (project: Project) => {
    let done = false
    const undo = async () => {
      if (done) return
      done = true
      stop()
      toast.dismiss(id)
      try {
        await api(`/projects/${project.id}`, { method: 'DELETE' })
        queryClient.removeQueries({ queryKey: [...PROJECTS_KEY, project.id] })
        await queryClient.invalidateQueries({ queryKey: PROJECTS_KEY, exact: true })
        await navigate({ to: '/', replace: true })
        toast(`« ${project.name} » n’a pas été créé.`)
      } catch (error) {
        toast.error(errorMessage(error))
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z') return
      // Ctrl Z in a field undoes the typing, not the project.
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, [contenteditable="true"]')) return
      event.preventDefault()
      void undo()
    }
    const stop = () => window.removeEventListener('keydown', onKeyDown)
    window.addEventListener('keydown', onKeyDown)

    const others = project.members.length - 1
    const id = toast.success('Projet créé', {
      description:
        others > 0
          ? `Avec ${others} autre${others > 1 ? 's' : ''} personne${others > 1 ? 's' : ''} dans l’équipe`
          : undefined,
      duration: Math.min(TOAST_MS, UNDO_CREATION_MS),
      action: {
        label: (
          <>
            Annuler <Kbd className="ml-1.5">Ctrl Z</Kbd>
          </>
        ),
        onClick: () => void undo(),
      },
      onDismiss: stop,
      onAutoClose: stop,
    })
  }
}
