import { Alert, AlertDescription } from '@repo/ui/components/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@repo/ui/components/alert-dialog'
import { Badge } from '@repo/ui/components/badge'
import { Button } from '@repo/ui/components/button'
import { Input } from '@repo/ui/components/input'
import { Label } from '@repo/ui/components/label'
import { cn } from '@repo/ui/lib/utils'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { CheckIcon, ChevronLeftIcon, CopyIcon, ExternalLinkIcon } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { SlackIcon } from '#components/icons'
import { ProjectMark } from '#components/project-mark'
import { Segmented, SegmentedItem } from '#components/segmented'
import { SettingsLayout } from '#components/settings'
import { ChannelPicker } from '#components/slack-channel'
import { api } from '#lib/api'
import { errorMessage } from '#lib/messages'
import { SLACK_KEY, slackQuery, type SlackSettings } from '#lib/slack'

export const Route = createFileRoute('/_app/parametres_/connecteurs_/slack')({
  staticData: { title: 'Paramètres' },
  beforeLoad: ({ context }) => {
    if (context.me.role !== 'admin') throw redirect({ to: '/' })
  },
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(slackQuery)
    return { crumb: 'Slack' }
  },
  head: () => ({ meta: [{ title: 'Slack · Connecteurs · Solen' }] }),
  component: SlackConnector,
})

/** The organization's Slack app (docs/adr/0010-connecteur-slack.md): connected, or how to. */
function SlackConnector() {
  const { me } = Route.useRouteContext()
  const { data } = useQuery(slackQuery)

  return (
    <SettingsLayout me={me}>
      <Link
        to="/parametres/connecteurs"
        className="-mb-4 flex items-center gap-1 self-start rounded-md text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <ChevronLeftIcon className="size-4" />
        Connecteurs
      </Link>
      {!data ? null : data.connection ? (
        <Connected slack={data} connection={data.connection} />
      ) : (
        <Connect manifest={data.manifest} />
      )}
    </SettingsLayout>
  )
}

function Header({
  title,
  badge,
  description,
  action,
}: {
  title: string
  badge?: ReactNode
  description: ReactNode
  action?: ReactNode
}) {
  return (
    <header className="flex flex-wrap items-center gap-4">
      <span className="flex size-11 flex-none items-center justify-center rounded-xl bg-secondary">
        <SlackIcon className="size-6" />
      </span>
      <div className="min-w-48 flex-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-[22px] font-semibold tracking-[-0.02em]">{title}</h1>
          {badge}
        </div>
        <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
      </div>
      {action}
    </header>
  )
}

const STEPS = [
  'Créer l’application dans Slack',
  'L’installer dans votre espace',
  'Coller les deux jetons',
]

/** Three steps, one open at a time; any of them can be reopened. */
function Connect({ manifest }: { manifest: string }) {
  const queryClient = useQueryClient()
  const [step, setStep] = useState(0)
  const [botToken, setBotToken] = useState('')
  const [appToken, setAppToken] = useState('')
  const connect = useMutation({
    mutationFn: () =>
      api<SlackSettings>('/organization/slack', {
        method: 'POST',
        body: { botToken: botToken.trim(), appToken: appToken.trim() },
      }),
    onSuccess: (data) => queryClient.setQueryData(SLACK_KEY, data),
  })

  async function copy() {
    try {
      await navigator.clipboard.writeText(manifest)
      toast.success('Manifeste copié')
    } catch {
      toast.error('Le manifeste n’a pas pu être copié.')
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    connect.mutate()
  }

  const contents = [
    <>
      <p className="text-sm text-muted-foreground">
        Copiez le manifeste. Sur Slack, choisissez « Create New App », puis « From a manifest », et
        collez-le.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void copy()}>
          <CopyIcon />
          Copier le manifeste
        </Button>
        <Button
          variant="outline"
          render={<a href="https://api.slack.com/apps" target="_blank" rel="noreferrer" />}
          nativeButton={false}
        >
          Ouvrir Slack
          <ExternalLinkIcon />
        </Button>
        <Button variant="ghost" onClick={() => setStep(1)}>
          Suivant
        </Button>
      </div>
    </>,
    <>
      <p className="text-sm text-muted-foreground">
        Dans Slack, cliquez sur « Install to Workspace » et autorisez l’application.
      </p>
      <Button className="self-start" onClick={() => setStep(2)}>
        C’est installé
      </Button>
    </>,
    <form onSubmit={submit} className="flex max-w-md flex-col gap-3.5">
      <TokenField
        id="slack-bot"
        label="Jeton du bot"
        where="dans « OAuth & Permissions »"
        placeholder="xoxb-…"
        value={botToken}
        onChange={setBotToken}
      />
      <TokenField
        id="slack-app"
        label="Jeton d’application"
        where="dans « Basic Information », portée connections:write"
        placeholder="xapp-…"
        value={appToken}
        onChange={setAppToken}
      />
      <p className="text-[13px] text-muted-foreground">
        Chiffrés sur votre serveur, jamais réaffichés.
      </p>
      {connect.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage(connect.error)}</AlertDescription>
        </Alert>
      ) : null}
      <Button
        type="submit"
        className="self-start"
        disabled={!botToken.trim() || !appToken.trim() || connect.isPending}
      >
        {connect.isPending ? 'Vérification…' : 'Connecter'}
      </Button>
    </form>,
  ]

  return (
    <>
      <Header
        title="Connecter Slack"
        description="Trois étapes. Aucune adresse publique n’est nécessaire."
        action={
          <span className="text-[13px] text-muted-foreground" aria-live="polite">
            Étape {step + 1} sur {STEPS.length}
          </span>
        }
      />
      <ol className="flex flex-col gap-2">
        {STEPS.map((title, index) => (
          <li key={title} className="rounded-xl border bg-card px-5 py-4">
            <button
              type="button"
              onClick={() => setStep(index)}
              aria-expanded={step === index}
              className="flex w-full items-center gap-3.5 rounded-md text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <span
                className={cn(
                  'flex size-7 flex-none items-center justify-center rounded-full text-xs font-semibold',
                  index < step
                    ? 'bg-success/14 text-success-soft'
                    : index === step
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-secondary text-muted-foreground',
                )}
              >
                {index < step ? <CheckIcon className="size-3.5" /> : index + 1}
              </span>
              <span
                className={cn('text-[15px] font-medium', step !== index && 'text-muted-foreground')}
              >
                {title}
              </span>
            </button>
            {step === index ? (
              <div className="flex flex-col gap-3.5 pt-3.5 pb-1 sm:pl-[42px]">
                {contents[index]}
              </div>
            ) : null}
          </li>
        ))}
      </ol>
    </>
  )
}

function TokenField({
  id,
  label,
  where,
  placeholder,
  value,
  onChange,
}: {
  id: string
  label: string
  where: string
  placeholder: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="flex-wrap">
        {label}
        <span className="font-normal text-muted-foreground">{where}</span>
      </Label>
      <Input
        id={id}
        type="password"
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  )
}

const dateTime = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })

/** Slack's codes an admin can act on; the others are shown as they are. */
function sendErrorMessage(code: string) {
  if (code === 'not_in_channel' || code === 'channel_not_found') {
    return 'Solen n’est pas dans le canal : invitez-le, ou choisissez un autre canal.'
  }
  if (code === 'is_archived') return 'Le canal est archivé : choisissez-en un autre.'
  if (['invalid_auth', 'token_revoked', 'account_inactive'].includes(code)) {
    return 'Slack refuse le jeton : déconnectez puis reconnectez.'
  }
  if (code === 'missing_scope') return 'Il manque un droit à l’application : réinstallez-la.'
  return `Réponse de Slack : ${code}.`
}

function Connected({
  slack,
  connection,
}: {
  slack: SlackSettings
  connection: NonNullable<SlackSettings['connection']>
}) {
  const queryClient = useQueryClient()
  const disconnect = useMutation({
    mutationFn: () => api('/organization/slack', { method: 'DELETE' }),
    onError: (error) => toast.error(errorMessage(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: SLACK_KEY }),
  })

  return (
    <>
      <Header
        title="Slack"
        badge={<Badge variant="success">Connecté</Badge>}
        description={
          <>
            Espace {connection.teamName}
            {connection.connectedBy ? ` · relié par ${connection.connectedBy}` : null}
          </>
        }
        action={
          <AlertDialog>
            <AlertDialogTrigger
              render={<Button variant="outline" disabled={disconnect.isPending} />}
            >
              Déconnecter
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Déconnecter Slack ?</AlertDialogTitle>
                <AlertDialogDescription>
                  Les annonces s’arrêtent et les canaux des projets sont oubliés. Ce qui a été gardé
                  dans Solen reste.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Annuler</AlertDialogCancel>
                <AlertDialogAction
                  disabled={disconnect.isPending}
                  onClick={() => disconnect.mutate()}
                >
                  Déconnecter
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        }
      />
      {connection.lastError ? (
        <Alert variant="warning" role="note">
          <AlertDescription>
            La dernière annonce n’a pas pu être publiée
            {connection.lastErrorAt
              ? ` (${dateTime.format(new Date(connection.lastErrorAt))})`
              : null}
            . {sendErrorMessage(connection.lastError)}
          </AlertDescription>
        </Alert>
      ) : null}
      <Channels projects={slack.projects} />
    </>
  )
}

/** Each open project and its channel, linked from here as from the project. */
function Channels({ projects }: { projects: SlackSettings['projects'] }) {
  const [search, setSearch] = useState('')
  const [unlinkedOnly, setUnlinkedOnly] = useState(false)
  const unlinked = projects.filter((project) => !project.channelName).length
  const query = search.trim().toLocaleLowerCase('fr')
  const shown = projects.filter(
    (project) =>
      project.name.toLocaleLowerCase('fr').includes(query) &&
      (!unlinkedOnly || !project.channelName),
  )

  return (
    <section aria-labelledby="channels" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 id="channels" className="flex-1 text-sm font-medium">
          Canaux des projets
        </h2>
        <Input
          type="search"
          aria-label="Chercher un projet"
          placeholder="Chercher un projet"
          className="w-48"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Segmented label="Projets affichés">
          <SegmentedItem chosen={!unlinkedOnly} onClick={() => setUnlinkedOnly(false)}>
            Tous {projects.length}
          </SegmentedItem>
          <SegmentedItem chosen={unlinkedOnly} onClick={() => setUnlinkedOnly(true)}>
            Sans canal {unlinked}
          </SegmentedItem>
        </Segmented>
      </div>
      <ul className="rounded-xl border bg-card p-1.5">
        {shown.map((project) => (
          <li key={project.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
            <ProjectMark projectId={project.id} name={project.name} />
            <Link
              to="/projets/$projectId"
              params={{ projectId: project.id }}
              className="min-w-40 flex-1 truncate text-sm font-medium hover:underline"
            >
              {project.name}
            </Link>
            <span className="max-w-48 truncate text-[13px] text-muted-foreground">
              {project.channelName ? `# ${project.channelName}` : 'Aucun canal'}
            </span>
            <ChannelPicker
              projectId={project.id}
              channel={
                project.channelId && project.channelName
                  ? { id: project.channelId, name: project.channelName }
                  : null
              }
              trigger={
                <Button
                  size="sm"
                  variant={project.channelName ? 'ghost' : 'outline'}
                  className="w-20"
                  aria-label={`${project.channelName ? 'Changer' : 'Relier'} le canal de ${project.name}`}
                />
              }
            >
              {project.channelName ? 'Changer' : 'Relier'}
            </ChannelPicker>
          </li>
        ))}
        {shown.length === 0 ? (
          <li className="px-3 py-3 text-sm text-muted-foreground">
            {projects.length === 0 ? 'Aucun projet en cours.' : 'Aucun projet ne correspond.'}
          </li>
        ) : null}
      </ul>
      <p className="text-[13px] text-muted-foreground">
        Les membres d’un canal relié voient les annonces du projet, même sans en faire partie.
      </p>
    </section>
  )
}
