import { Badge } from '@repo/ui/components/badge'
import { Button } from '@repo/ui/components/button'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { CalendarIcon, GitHubIcon, PennylaneIcon, SlackIcon } from '#components/icons'
import { SettingsHeader, SettingsLayout } from '#components/settings'
import { slackQuery } from '#lib/slack'

export const Route = createFileRoute('/_app/parametres_/connecteurs')({
  staticData: { title: 'Paramètres' },
  beforeLoad: ({ context }) => {
    if (context.me.role !== 'admin') throw redirect({ to: '/' })
  },
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(slackQuery)
    return { crumb: 'Connecteurs' }
  },
  head: () => ({ meta: [{ title: 'Connecteurs · Paramètres · Solen' }] }),
  component: ConnectorsSettings,
})

const SLACK_USES = [
  ['Étapes annoncées', 'Le canal du projet suit les validations.'],
  ['Décisions et tâches', 'Un message se garde dans le projet, sans recopie.'],
  ['Preuves', 'Un accord écrit sert de preuve à une étape.'],
] as const

/** What is coming, shown greyed: no connector but Slack exists yet. */
const LATER = [
  { name: 'GitHub', use: 'Pull requests liées aux tâches', icon: GitHubIcon },
  { name: 'Pennylane', use: 'Achats et factures du budget', icon: PennylaneIcon },
  { name: 'Google Agenda', use: 'Réunions et échéances', icon: CalendarIcon },
  { name: 'Microsoft Outlook', use: 'Réunions et échéances', icon: CalendarIcon },
]

function ConnectorsSettings() {
  const { me } = Route.useRouteContext()
  const { data } = useQuery(slackQuery)
  const connection = data?.connection

  return (
    <SettingsLayout me={me}>
      <SettingsHeader
        title="Connecteurs"
        description="Reliez Solen aux outils que votre équipe utilise déjà."
      />
      <section
        aria-labelledby="slack"
        className="flex flex-col gap-5 rounded-xl border bg-card p-6"
      >
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex size-11 flex-none items-center justify-center rounded-xl bg-secondary">
            <SlackIcon className="size-6" />
          </span>
          <div className="min-w-48 flex-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 id="slack" className="text-[17px] font-semibold">
                Slack
              </h2>
              {connection?.lastError ? (
                <Badge variant="secondary" className="text-warning-soft">
                  À vérifier
                </Badge>
              ) : connection ? (
                <Badge variant="success">Connecté</Badge>
              ) : null}
            </div>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {connection
                ? `Espace ${connection.teamName}`
                : 'Ce qui se décide dans une conversation reste dans le projet.'}
            </p>
          </div>
          <Button
            variant={connection ? 'outline' : 'default'}
            render={<Link to="/parametres/connecteurs/slack" />}
            nativeButton={false}
          >
            {connection ? 'Gérer' : 'Configurer'}
          </Button>
        </div>
        <ul className="grid gap-4 sm:grid-cols-3">
          {SLACK_USES.map(([title, text]) => (
            <li key={title} className="text-[13px] leading-normal">
              <div className="font-medium">{title}</div>
              <p className="text-muted-foreground">{text}</p>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="later" className="flex flex-col gap-3">
        <h2 id="later" className="text-sm font-medium text-muted-foreground">
          Plus tard
        </h2>
        <ul className="grid gap-2.5 sm:grid-cols-2">
          {LATER.map((connector) => (
            <li key={connector.name} className="flex items-center gap-3 rounded-xl border p-4">
              <span className="flex size-9 flex-none items-center justify-center rounded-[10px] bg-secondary">
                <connector.icon className="size-[18px] opacity-60 grayscale" />
              </span>
              <div className="min-w-0 text-muted-foreground">
                <div className="text-sm font-medium">{connector.name}</div>
                <p className="text-[13px]">{connector.use}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <p className="text-[13px] text-muted-foreground">
        Les connecteurs tournent sur votre serveur, sans intermédiaire. Les jetons sont chiffrés.
      </p>
    </SettingsLayout>
  )
}
