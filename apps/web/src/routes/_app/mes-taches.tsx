import { createFileRoute } from '@tanstack/react-router'
import { PersonIcon } from '#components/icons'
import { MyTasks } from '#components/my-tasks'
import { PageBody, PageHeader } from '#components/page'
import { assignedTasksQuery } from '#lib/tasks'

export const Route = createFileRoute('/_app/mes-taches')({
  staticData: { title: 'Mes tâches' },
  loader: ({ context }) => context.queryClient.ensureQueryData(assignedTasksQuery),
  head: () => ({ meta: [{ title: 'Mes tâches · Ariane' }] }),
  component: MyTasksPage,
})

/** The user's open tasks across every project, late first. */
function MyTasksPage() {
  return (
    <>
      <PageHeader icon={PersonIcon} title="Mes tâches" width="narrow" />
      <PageBody width="narrow">
        <MyTasks />
      </PageBody>
    </>
  )
}
