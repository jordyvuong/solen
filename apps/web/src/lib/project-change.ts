import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { errorMessage } from './messages'
import { PROJECTS_KEY, projectQuery, type Project } from './projects'

/** A change to a project: what the screen shows at once, and the request that makes it real. */
export interface ProjectChange {
  apply: (project: Project) => Project
  request: () => Promise<unknown>
}

/**
 * Applies a change on screen at once (optimistic, CLAUDE.md), sends it, and rolls
 * back with the API's reason if it is refused. Then every project query refetches:
 * the page, and the list (menu, palette) for a new name, code or icon.
 */
/** Every change to one project: `useIsMutating` with it tells whether one is still being saved. */
export const projectChangeKey = (projectId: string) => ['project-change', projectId] as const

export function useProjectChange(projectId: string) {
  const queryClient = useQueryClient()
  const key = projectQuery(projectId).queryKey

  return useMutation({
    mutationKey: projectChangeKey(projectId),
    mutationFn: (change: ProjectChange) => change.request(),
    onMutate: async (change) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData(key)
      queryClient.setQueryData(key, (current) => (current ? change.apply(current) : current))
      return { previous }
    },
    onError: (error, _change, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous)
      toast.error(errorMessage(error))
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: PROJECTS_KEY }),
  })
}
