import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'
import { showUndoToast } from '#components/undo-toast'
import { api } from '#lib/api'
import { errorMessage } from '#lib/messages'
import { PROJECTS_KEY, type Project } from '#lib/projects'

/**
 * "Projet créé" toast (CreationFin mockup): undoing deletes the project
 * (DELETE /api/projects/:id, author only, for UNDO_CREATION_MS) and goes back home.
 */
export function useUndoCreation() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  return (project: Project) => {
    const others = project.members.length - 1
    showUndoToast({
      title: 'Projet créé',
      description:
        others > 0
          ? `Avec ${others} autre${others > 1 ? 's' : ''} personne${others > 1 ? 's' : ''} dans l’équipe`
          : undefined,
      onUndo: async () => {
        try {
          await api(`/projects/${project.id}`, { method: 'DELETE' })
          queryClient.removeQueries({ queryKey: [...PROJECTS_KEY, project.id] })
          await queryClient.invalidateQueries({ queryKey: PROJECTS_KEY, exact: true })
          await navigate({ to: '/', replace: true })
          toast(`« ${project.name} » n’a pas été créé.`)
        } catch (error) {
          toast.error(errorMessage(error))
        }
      },
    })
  }
}
