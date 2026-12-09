import { Card } from '@repo/ui/components/card'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@repo/ui/components/empty'
import { buttonVariants } from '@repo/ui/components/button'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import type { TaskStatus } from '@repo/core'
import { ApprovalIcon, DocumentIcon, HomeIcon } from '#components/icons'
import { PageBody, PageHeader, PageTabs, Section } from '#components/page'
import { awaitingQuery, awaitingTitle } from '#lib/gates'
import { formatDay } from '#lib/projects'
import { assignedTasksQuery, dueLabel, type AssignedTask } from '#lib/tasks'

export const Route = createFileRoute('/_app/')({
  staticData: { title: 'Accueil' },
  // Prefetched: the block never flashes "rien à décider" before the list arrives.
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(awaitingQuery),
      context.queryClient.ensureQueryData(assignedTasksQuery),
    ]),
  head: () => ({ meta: [{ title: 'Ce qui m’attend · Ariane' }] }),
  component: Home,
})

// "Ce qui m'attend" from the Main mockup: the decisions awaiting the user and their tasks.
// Milestones reached come later: that figure stays at zero.

/** "il y a 2 h", "le 6 janv.". */
function ago(iso: string) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
  if (minutes < 1) return 'à l’instant'
  if (minutes < 60) return `il y a ${minutes} min`
  if (minutes < 24 * 60) return `il y a ${Math.round(minutes / 60)} h`
  return `le ${formatDay(iso.slice(0, 10))}`
}

const OVERVIEW = [
  { label: 'Décisions en attente', note: 'Passages d’étape à examiner' },
  { label: 'Tâches terminées', note: 'Cette semaine' },
  { label: 'Étapes franchies', note: 'Ce mois-ci' },
]

/** The four columns of the user's tasks: how many, and what to know about each. */
function taskColumns(tasks: AssignedTask[], doneThisWeek: number) {
  const of = (status: TaskStatus) => tasks.filter((task) => task.status === status)
  const todo = of('todo')
  const next = todo.find((task) => task.dueDate)
  const inProgress = of('in_progress')
  const late = inProgress.filter(
    (task) => task.dueDate && dueLabel(task.dueDate, task.status).late,
  ).length
  return [
    {
      label: 'À faire',
      dot: 'bg-foreground/40',
      count: todo.length,
      note: next?.dueDate
        ? `Prochaine : ${dueLabel(next.dueDate, next.status).text.toLowerCase()}`
        : todo.length > 0
          ? 'Sans échéance'
          : 'Rien à faire',
    },
    {
      label: 'En cours',
      dot: 'bg-info',
      count: inProgress.length,
      note:
        late > 0 ? `${late} en retard` : inProgress.length > 0 ? 'Dans les temps' : 'Rien en cours',
      alert: late > 0,
    },
    {
      label: 'En revue',
      dot: 'bg-warning',
      count: of('in_review').length,
      note: of('in_review').length > 0 ? 'À relire' : 'Rien à relire',
    },
    { label: 'Terminées', dot: 'bg-success', count: doneThisWeek, note: 'Cette semaine' },
  ]
}

function Home() {
  const { me } = Route.useRouteContext()
  const firstName = me.user.name.split(' ')[0]
  const { data: awaiting = [] } = useQuery(awaitingQuery)
  const { data: mine } = useQuery(assignedTasksQuery)
  const open = mine?.tasks.length ?? 0
  const doneThisWeek = mine?.doneThisWeek ?? 0

  return (
    <>
      <PageHeader icon={HomeIcon} title="Ce qui m’attend">
        <p className="text-[13px] text-muted-foreground">Bonjour {firstName}</p>
      </PageHeader>
      {/* The lists live in the menu ("Mes tâches", "Validations"): the home page sums them up. */}
      <PageTabs
        label="Vues de l’accueil"
        tabs={[
          { label: 'Résumé', icon: HomeIcon, to: '/' },
          { label: 'À valider', icon: ApprovalIcon, soon: true },
          { label: 'Activité', icon: DocumentIcon, soon: true },
        ]}
      />
      <PageBody>
        <Section title="Vue d’ensemble">
          <div className="grid gap-3.5 md:grid-cols-3">
            {OVERVIEW.map((item, index) => (
              <Card key={item.label} className="hatch flex flex-col gap-3 px-5 py-[18px]">
                <span className="text-sm text-muted-foreground">{item.label}</span>
                <span className="num text-4xl leading-none font-semibold tracking-[-0.03em]">
                  {/* Milestones reached come later. */}
                  {index === 0 ? awaiting.length : index === 1 ? doneThisWeek : 0}
                </span>
                <span className="text-[13px] text-muted-foreground">{item.note}</span>
              </Card>
            ))}
          </div>
        </Section>

        <Section title="À décider">
          {awaiting.length === 0 ? (
            <Card>
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <ApprovalIcon />
                  </EmptyMedia>
                  <EmptyTitle>Rien à décider pour l’instant</EmptyTitle>
                  <EmptyDescription>
                    Les passages d’étape qui attendent votre décision apparaîtront ici, puis les
                    achats au-dessus de votre seuil et les documents à relire.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            </Card>
          ) : (
            <Card className="gap-0 overflow-hidden py-0">
              <ul aria-label="Décisions en attente">
                {awaiting.map((gate, index) => (
                  <li
                    key={gate.id}
                    className={`flex items-center gap-3.5 px-[18px] py-3.5 hover:bg-foreground/[0.025] ${index > 0 ? 'border-t' : ''}`}
                  >
                    <ApprovalIcon className="size-5 flex-none text-info" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{awaitingTitle(gate)}</div>
                      <div className="truncate text-[13px] text-muted-foreground">
                        {gate.projectName}
                        {gate.requesterName
                          ? ` · ${gate.requesterName}, ${ago(gate.createdAt)}`
                          : ''}
                        {gate.kind === 'phase' && gate.criteria.total > 0 ? (
                          <>
                            {' · '}
                            <span
                              className={
                                gate.criteria.done === gate.criteria.total
                                  ? 'text-success-soft'
                                  : 'text-warning-soft'
                              }
                            >
                              {gate.criteria.done} critère{gate.criteria.done > 1 ? 's' : ''} sur{' '}
                              {gate.criteria.total}
                            </span>
                          </>
                        ) : null}
                      </div>
                    </div>
                    <Link
                      {...(gate.kind === 'spec'
                        ? {
                            to: '/projets/$projectId/cahier-des-charges' as const,
                            params: { projectId: gate.projectId },
                            search: { version: gate.id },
                          }
                        : {
                            to: '/projets/$projectId/validations/$gateId' as const,
                            params: { projectId: gate.projectId, gateId: gate.id },
                          })}
                      className={buttonVariants({ size: 'sm' })}
                    >
                      Examiner
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </Section>

        <Section
          title="Mes tâches"
          aside={
            <Link
              to="/mes-taches"
              className="num text-[13px] text-muted-foreground hover:text-foreground"
            >
              {open} ouverte{open > 1 ? 's' : ''}
            </Link>
          }
        >
          <Card className="grid grid-cols-2 gap-0 py-0 md:grid-cols-4">
            {taskColumns(mine?.tasks ?? [], doneThisWeek).map((column, index) => (
              // Each column leads to the list itself.
              <Link
                key={column.label}
                to="/mes-taches"
                className={`flex items-center gap-3 px-4 py-3.5 outline-none hover:bg-foreground/[0.025] focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset ${index % 2 ? 'border-l' : ''} ${index > 1 ? 'border-t md:border-t-0' : ''} ${index === 2 ? 'md:border-l' : ''} ${index === 0 ? 'rounded-l-xl' : ''} ${index === 3 ? 'rounded-r-xl' : ''}`}
              >
                <span aria-hidden="true" className={`size-2 rounded-full ${column.dot}`} />
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2 text-sm font-medium">
                    {column.label}
                    <span className="num text-muted-foreground">{column.count}</span>
                  </div>
                  <div
                    className={`num truncate text-xs ${column.alert ? 'text-destructive-soft' : 'text-muted-foreground'}`}
                  >
                    {column.note}
                  </div>
                </div>
              </Link>
            ))}
          </Card>
        </Section>
      </PageBody>
    </>
  )
}
