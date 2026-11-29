import { TRASH_RETENTION_DAYS } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@repo/ui/components/empty'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { toast } from 'sonner'
import { TrashIcon } from '#components/icons'
import { PageBody, PageHeader } from '#components/page'
import { ProjectIcon } from '#components/project-icon'
import { api } from '#lib/api'
import { errorMessage } from '#lib/messages'
import { formatDay, PROJECTS_KEY, trashQuery, type TrashedProject } from '#lib/projects'

export const Route = createFileRoute('/_app/projets/corbeille')({
  staticData: { title: 'Corbeille' },
  head: () => ({ meta: [{ title: 'Corbeille · Ariane' }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(trashQuery),
  component: TrashPage,
})

const day = (iso: string) => formatDay(iso.slice(0, 10), true)

/**
 * Projects put in the trash that the user may restore (their own as project
 * manager, all of them as admin), until they are deleted for good.
 */
function TrashPage() {
  const queryClient = useQueryClient()
  const { data: projects = [] } = useQuery(trashQuery)

  const restore = useMutation({
    mutationFn: (project: TrashedProject) =>
      api(`/projects/${project.id}/restore`, { method: 'POST' }),
    onMutate: async (project) => {
      await queryClient.cancelQueries({ queryKey: trashQuery.queryKey })
      const previous = queryClient.getQueryData(trashQuery.queryKey)
      queryClient.setQueryData(trashQuery.queryKey, (list) =>
        list?.filter((p) => p.id !== project.id),
      )
      return { previous }
    },
    onSuccess: (_result, project) => toast(`« ${project.name} » est de retour dans vos projets.`),
    onError: (error, _project, context) => {
      if (context?.previous) queryClient.setQueryData(trashQuery.queryKey, context.previous)
      toast.error(errorMessage(error))
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: PROJECTS_KEY }),
  })

  return (
    <>
      <PageHeader icon={TrashIcon} title="Corbeille" width="narrow" />
      <PageBody width="narrow">
        <p className="text-sm text-muted-foreground">
          Un projet mis à la corbeille se restaure pendant {TRASH_RETENTION_DAYS} jours, puis il est
          supprimé définitivement avec ses phases et son équipe.
        </p>
        {projects.length === 0 ? (
          <div className="rounded-xl border bg-card">
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <TrashIcon />
                </EmptyMedia>
                <EmptyTitle>La corbeille est vide</EmptyTitle>
                <EmptyDescription>
                  Les projets que vous mettez à la corbeille apparaissent ici.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </div>
        ) : (
          <ul aria-label="Projets à la corbeille" className="rounded-xl border bg-card">
            {projects.map((project, index) => (
              <li
                key={project.id}
                className={`flex flex-wrap items-center gap-x-3.5 gap-y-2 px-4 py-3.5 ${index > 0 ? 'border-t' : ''}`}
              >
                <ProjectIcon
                  icon={project.icon}
                  className="size-[18px] flex-none text-muted-foreground"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">
                    {project.name}
                    <span className="num font-normal text-muted-foreground"> · {project.code}</span>
                  </div>
                  <div className="num text-xs text-muted-foreground">
                    Supprimé le {day(project.deletedAt)}
                    {project.deletedByName ? ` par ${project.deletedByName}` : ''} · définitivement
                    le {day(project.purgeAt)}
                  </div>
                </div>
                <Button variant="outline" size="sm" onClick={() => restore.mutate(project)}>
                  Restaurer
                </Button>
              </li>
            ))}
          </ul>
        )}
      </PageBody>
    </>
  )
}
