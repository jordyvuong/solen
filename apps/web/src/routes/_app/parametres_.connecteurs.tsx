import { Alert, AlertDescription } from '@repo/ui/components/alert'
import { Badge } from '@repo/ui/components/badge'
import { Button } from '@repo/ui/components/button'
import { Input } from '@repo/ui/components/input'
import { Label } from '@repo/ui/components/label'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { SlackIcon } from '#components/icons'
import { ProjectMark } from '#components/project-mark'
import {
  SettingsBlock,
  SettingsHeader,
  SettingsLayout,
  SettingsRow,
  SettingsSection,
} from '#components/settings'
import { api } from '#lib/api'
import { errorMessage } from '#lib/messages'
import { SLACK_KEY, slackQuery, type SlackSettings } from '#lib/slack'

export const Route = createFileRoute('/_app/parametres_/connecteurs')({
  staticData: { title: 'Paramètres' },
  beforeLoad: ({ context }) => {
    if (context.me.role !== 'admin') throw redirect({ to: '/' })
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(slackQuery),
  head: () => ({ meta: [{ title: 'Connecteurs · Paramètres · Solen' }] }),
  component: ConnectorsSettings,
})

/** The organization's Slack app (docs/adr/0010-connecteur-slack.md): connected, or how to. */
function ConnectorsSettings() {
  const { me } = Route.useRouteContext()
  const { data } = useQuery(slackQuery)

  return (
    <SettingsLayout me={me}>
      <SettingsHeader
        title="Connecteurs"
        description="Ce qui relie Solen aux outils que l’équipe utilise déjà."
      />
      {!data ? null : data.connection ? (
        <Connected slack={data} connection={data.connection} />
      ) : (
        <Connect manifest={data.manifest} />
      )}
    </SettingsLayout>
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
      <SettingsSection title="Slack">
        <SettingsRow
          icon={<SlackIcon />}
          title={
            <span className="flex items-center gap-2.5">
              {connection.teamName}
              <Badge variant="secondary">Connecté</Badge>
            </span>
          }
          description={
            <>
              {connection.connectedBy ? `Par ${connection.connectedBy}. ` : null}
              Les étapes des projets sont annoncées dans leur canal. Sur un message, « Garder dans
              Solen » en fait une décision, une preuve d’étape ou une tâche.
            </>
          }
          control={
            <Button
              variant="outline"
              disabled={disconnect.isPending}
              onClick={() => disconnect.mutate()}
            >
              Déconnecter
            </Button>
          }
        />
      </SettingsSection>
      {slack.projects.length > 0 ? (
        <SettingsSection title="Canaux des projets" hint="Ils se choisissent depuis le projet">
          {slack.projects.map((project) => (
            <SettingsRow
              key={project.id}
              icon={<ProjectMark projectId={project.id} name={project.name} />}
              title={
                <Link
                  to="/projets/$projectId"
                  params={{ projectId: project.id }}
                  className="hover:underline"
                >
                  {project.name}
                </Link>
              }
              control={
                <span className="text-sm text-muted-foreground">
                  {project.channelName ? `# ${project.channelName}` : 'Aucun canal'}
                </span>
              }
            />
          ))}
        </SettingsSection>
      ) : null}
    </>
  )
}

function Connect({ manifest }: { manifest: string }) {
  const queryClient = useQueryClient()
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

  return (
    <SettingsSection
      title="Slack"
      after={
        <p className="text-[13px] text-muted-foreground">
          Aucune adresse publique n’est nécessaire : c’est Solen qui se connecte à Slack.
        </p>
      }
    >
      <SettingsRow
        title="1. Créer l’application dans Slack"
        description="Copiez le manifeste, puis choisissez « Create New App », « From a manifest ». Installez-la dans votre espace."
        control={
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => void copy()}>
              Copier le manifeste
            </Button>
            <Button
              variant="outline"
              render={<a href="https://api.slack.com/apps" target="_blank" rel="noreferrer" />}
              nativeButton={false}
            >
              Ouvrir Slack
            </Button>
          </div>
        }
      />
      <SettingsBlock>
        <form onSubmit={submit} className="flex flex-col gap-3.5">
          <div>
            <div className="text-sm font-medium">2. Coller les deux jetons</div>
            <p className="mt-[3px] text-[13px] text-muted-foreground">
              Ils sont chiffrés, et ne seront plus jamais affichés.
            </p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="slack-bot">Jeton du bot (OAuth & Permissions)</Label>
            <Input
              id="slack-bot"
              type="password"
              autoComplete="off"
              placeholder="xoxb-…"
              value={botToken}
              onChange={(event) => setBotToken(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="slack-app">
              Jeton d’application, portée connections:write (Basic Information)
            </Label>
            <Input
              id="slack-app"
              type="password"
              autoComplete="off"
              placeholder="xapp-…"
              value={appToken}
              onChange={(event) => setAppToken(event.target.value)}
            />
          </div>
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
        </form>
      </SettingsBlock>
    </SettingsSection>
  )
}
