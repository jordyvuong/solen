import { useQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { PersonIcon } from '#components/icons'
import { MyTaskPanel } from '#components/my-task-panel'
import { MyTasks } from '#components/my-tasks'
import { PageBody, PageHeader } from '#components/page'
import { assignedTasksQuery, myTaskGroups } from '#lib/tasks'

/** The open task lives in the URL, so it can be shared and Back closes it. */
interface MyTasksSearch {
  /** The open task, by its number ("RSW-12"), and its project. */
  tache?: string
  projet?: string
  /** In the large window rather than the panel. */
  agrandie?: true
  /** The project the list is narrowed to. */
  filtre?: string
}

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined)

export const Route = createFileRoute('/_app/mes-taches')({
  staticData: { title: 'Mes tâches' },
  validateSearch: (search: Record<string, unknown>): MyTasksSearch => ({
    tache: text(search.tache),
    projet: text(search.projet),
    filtre: text(search.filtre),
    ...(search.agrandie === true || search.agrandie === 'true' ? { agrandie: true as const } : {}),
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(assignedTasksQuery),
  head: () => ({ meta: [{ title: 'Mes tâches · Solen' }] }),
  component: MyTasksPage,
})

/** The user's open tasks across every project, late first, each opened in place. */
function MyTasksPage() {
  const { tache, projet, agrandie, filtre } = Route.useSearch()
  const { me } = Route.useRouteContext()
  const navigate = useNavigate({ from: Route.fullPath })
  const { data } = useQuery(assignedTasksQuery)
  const close = () => void navigate({ search: { filtre } })
  const mine = myTaskGroups(data?.tasks ?? []).flatMap((group) => group.tasks)

  return (
    <div className="flex h-full min-h-0">
      <div className="min-w-0 flex-1 overflow-y-auto">
        <PageHeader icon={PersonIcon} title="Mes tâches" width="narrow" />
        <PageBody width="narrow">
          <MyTasks
            selected={tache}
            projectId={filtre}
            onProjectChange={(next) =>
              void navigate({
                search: (previous) => ({ ...previous, filtre: next }),
                replace: true,
              })
            }
          />
        </PageBody>
      </div>
      {tache && projet ? (
        <MyTaskPanel
          projectId={projet}
          taskKey={tache}
          mine={mine.filter((task) => task.projectId === projet)}
          me={{ id: me.user.id, role: me.role ?? 'member' }}
          expanded={Boolean(agrandie)}
          onExpand={(expanded) =>
            void navigate({
              search: { filtre, tache, projet, ...(expanded ? { agrandie: true as const } : {}) },
              replace: true,
            })
          }
          onOpen={(key) =>
            void navigate({ search: { filtre, tache: key, projet, agrandie: true }, replace: true })
          }
          onClose={close}
        />
      ) : null}
    </div>
  )
}
