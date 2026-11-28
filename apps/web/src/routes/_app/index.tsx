import { Card } from '@repo/ui/components/card'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@repo/ui/components/empty'
import { createFileRoute } from '@tanstack/react-router'
import { ApprovalIcon, DocumentIcon, HomeIcon, PersonIcon } from '#components/icons'
import { PageBody, PageHeader, PageTabs, Section } from '#components/page'

export const Route = createFileRoute('/_app/')({
  staticData: { title: 'Accueil' },
  head: () => ({ meta: [{ title: 'Ce qui m’attend · Ariane' }] }),
  component: Home,
})

// "Ce qui m'attend" from the Main mockup. Projects, tasks and validations come in
// v0.1: until then every figure is zero and each block says what will appear there.

const OVERVIEW = [
  { label: 'Décisions en attente', note: 'Validations d’étape et achats à approuver' },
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
            {OVERVIEW.map((item) => (
              <Card key={item.label} className="hatch flex flex-col gap-3 px-5 py-[18px]">
                <span className="text-sm text-muted-foreground">{item.label}</span>
                <span className="num text-4xl leading-none font-semibold tracking-[-0.03em]">
                  0
                </span>
                <span className="text-[13px] text-muted-foreground">{item.note}</span>
              </Card>
            ))}
          </div>
        </Section>

        <Section title="À décider">
          <Card>
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ApprovalIcon />
                </EmptyMedia>
                <EmptyTitle>Rien à décider pour l’instant</EmptyTitle>
                <EmptyDescription>
                  Les passages d’étape, les achats au-dessus de votre seuil et les documents à
                  relire apparaîtront ici.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </Card>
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
