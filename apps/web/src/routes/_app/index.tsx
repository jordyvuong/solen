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
import { ApprovalIcon, DocumentIcon, HomeIcon, PersonIcon } from '#components/icons'
import { PageBody, PageHeader, PageTabs, Section } from '#components/page'
import { awaitingQuery, awaitingTitle } from '#lib/gates'
import { formatDay } from '#lib/projects'

export const Route = createFileRoute('/_app/')({
  staticData: { title: 'Accueil' },
  // Prefetched: the block never flashes "rien à décider" before the list arrives.
  loader: ({ context }) => context.queryClient.ensureQueryData(awaitingQuery),
  head: () => ({ meta: [{ title: 'Ce qui m’attend · Ariane' }] }),
  component: Home,
})

// "Ce qui m'attend" from the Main mockup. Decisions awaiting the user are real;
// tasks come next: until then their figures are zero and each block says what will appear.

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

const TASK_COLUMNS = [
  { label: 'À faire', dot: 'bg-foreground/40' },
  { label: 'En cours', dot: 'bg-info' },
  { label: 'En revue', dot: 'bg-warning' },
  { label: 'Terminées', dot: 'bg-success' },
]

function Home() {
  const { me } = Route.useRouteContext()
  const firstName = me.user.name.split(' ')[0]
  const { data: awaiting = [] } = useQuery(awaitingQuery)

  return (
    <>
      <PageHeader icon={HomeIcon} title="Ce qui m’attend">
        <p className="text-[13px] text-muted-foreground">Bonjour {firstName}</p>
      </PageHeader>
      <PageTabs
        label="Vues de l’accueil"
        tabs={[
          { label: 'Résumé', icon: HomeIcon, to: '/' },
          { label: 'Assignées à moi', icon: PersonIcon, soon: true },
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
                  {/* Decisions are real; tasks and milestones come with tasks. */}
                  {index === 0 ? awaiting.length : 0}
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
                      to="/projets/$projectId/validations/$gateId"
                      params={{ projectId: gate.projectId, gateId: gate.id }}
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
          aside={<span className="num text-[13px] text-muted-foreground">0 ouverte</span>}
        >
          <Card className="grid grid-cols-2 md:grid-cols-4">
            {TASK_COLUMNS.map((column, index) => (
              <div
                key={column.label}
                className={`flex items-center gap-3 px-4 py-3.5 ${index % 2 ? 'border-l' : ''} ${index > 1 ? 'border-t md:border-t-0' : ''} ${index === 2 ? 'md:border-l' : ''}`}
              >
                <span aria-hidden="true" className={`size-2 rounded-full ${column.dot}`} />
                <div>
                  <div className="text-sm font-medium">{column.label}</div>
                  <div className="num text-xs text-muted-foreground">0 tâche</div>
                </div>
              </div>
            ))}
          </Card>
        </Section>
      </PageBody>
    </>
  )
}
