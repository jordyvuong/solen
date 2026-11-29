import { TRASH_RETENTION_DAYS } from '@repo/core'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@repo/ui/components/alert-dialog'
import { useQueryClient } from '@tanstack/react-query'
import { useMatch, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'
import { showUndoToast } from '#components/undo-toast'
import { api } from '#lib/api'
import { errorMessage } from '#lib/messages'
import { PROJECTS_KEY, projectsQuery } from '#lib/projects'

type Target = { id: string; name: string }

/**
 * "Mettre à la corbeille", after a confirmation: the project leaves the menu and
 * its page at once (optimistic), then a toast offers to undo (Ctrl Z). It stays
 * restorable from the trash page for TRASH_RETENTION_DAYS.
 *
 * `ask(project)` opens the confirmation; render `dialog` once where the hook is used.
 */
export function useTrashProject() {
  const [target, setTarget] = useState<Target | null>(null)
  // Apart from the target, so the title keeps its name while the dialog fades out.
  const [open, setOpen] = useState(false)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const current = useMatch({ from: '/_app/projets/$projectId', shouldThrow: false })

  async function restore(project: { id: string; name: string }) {
    try {
      await api(`/projects/${project.id}/restore`, { method: 'POST' })
      toast(`« ${project.name} » est de retour.`)
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      await queryClient.invalidateQueries({ queryKey: PROJECTS_KEY })
    }
  }

  async function trash(project: Target) {
    const list = projectsQuery.queryKey
    const previous = queryClient.getQueryData(list)
    await queryClient.cancelQueries({ queryKey: list })
    queryClient.setQueryData(list, (projects) => projects?.filter((p) => p.id !== project.id))
    if (current?.params.projectId === project.id) {
      await navigate({ to: '/', replace: true })
    }
    try {
      await api(`/projects/${project.id}/trash`, { method: 'POST' })
    } catch (error) {
      queryClient.setQueryData(list, previous)
      toast.error(errorMessage(error))
      return
    }
    queryClient.removeQueries({ queryKey: [...PROJECTS_KEY, project.id] })
    void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY })
    showUndoToast({
      title: 'Projet mis à la corbeille',
      description: `Restaurable pendant ${TRASH_RETENTION_DAYS} jours.`,
      onUndo: () => restore(project),
    })
  }

  const dialog = (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Mettre « {target?.name} » à la corbeille ?</AlertDialogTitle>
          <AlertDialogDescription>
            Il disparaît pour toute l’équipe. Vous pourrez le restaurer depuis la corbeille pendant{' '}
            {TRASH_RETENTION_DAYS} jours, puis il sera supprimé définitivement.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Annuler</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              if (target) void trash(target)
              setOpen(false)
            }}
          >
            Mettre à la corbeille
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )

  return {
    ask: (project: Target) => {
      setTarget(project)
      setOpen(true)
    },
    dialog,
  }
}
