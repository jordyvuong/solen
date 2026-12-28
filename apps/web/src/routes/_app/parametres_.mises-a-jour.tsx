import type { AvailableRelease } from '@repo/core'
import { Alert, AlertDescription, AlertTitle } from '@repo/ui/components/alert'
import { Button } from '@repo/ui/components/button'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { CircleAlert, Copy, ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import { FormMessage } from '#components/auth-shell'
import {
  SettingsBlock,
  SettingsHeader,
  SettingsLayout,
  SettingsSection,
} from '#components/settings'
import { NoteList, ReleaseSections } from '#components/whats-new'
import { api } from '#lib/api'
import { errorMessage } from '#lib/messages'
import { RELEASES_URL, releaseDay, updatesQuery, type UpdatesView } from '#lib/updates'

export const Route = createFileRoute('/_app/parametres_/mises-a-jour')({
  staticData: { title: 'Paramètres' },
  beforeLoad: ({ context }) => {
    if (context.me.role !== 'admin') throw redirect({ to: '/' })
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(updatesQuery),
  head: () => ({ meta: [{ title: 'Mises à jour · Paramètres · Solen' }] }),
  component: UpdatesSettings,
})

/** Versions listed one by one; the others are on GitHub. */
const SHOWN_RELEASES = 3

const COMMANDS = [
  'docker compose -f deploy/docker-compose.yml pull',
  'docker compose -f deploy/docker-compose.yml up -d',
].join('\n')

const checkedFormat = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
})

/** The installed version, the ones published since and how to install them (ADR 0011). */
function UpdatesSettings() {
  const { me } = Route.useRouteContext()
  const { data } = useQuery(updatesQuery)
  if (!data?.check) return null
  const { current, check } = data
  const latest = check.newer[0]

  return (
    <SettingsLayout me={me}>
      <SettingsHeader
        title="Mises à jour"
        description={
          <>
            Solen {current.version} est installée.{' '}
            {latest
              ? `La ${latest.version} est sortie${latest.date ? ` le ${releaseDay(latest.date)}` : ''}.`
              : check.enabled && check.checkedAt && !check.failed
                ? 'C’est la dernière version.'
                : ''}
          </>
        }
      />

      {latest ? (
        <Available releases={check.newer} />
      ) : current.notes ? (
        <SettingsSection title={`Dans la ${current.version}`}>
          <SettingsBlock>
            <ReleaseSections notes={current.notes} />
          </SettingsBlock>
        </SettingsSection>
      ) : null}

      <Check check={check} />
    </SettingsLayout>
  )
}

function Available({ releases }: { releases: AvailableRelease[] }) {
  // Skipping versions, what each one asked for still has to be done.
  const breaking = releases.flatMap((release) => release.breaking)

  async function copy() {
    try {
      await navigator.clipboard.writeText(COMMANDS)
      toast.success('Commandes copiées')
    } catch {
      toast.error('Copie impossible : sélectionnez les commandes à la main.')
    }
  }

  return (
    <>
      {breaking.length > 0 ? (
        <Alert variant="warning" role="note">
          <CircleAlert />
          <AlertTitle>Avant de mettre à jour</AlertTitle>
          <AlertDescription>
            <NoteList items={breaking} />
          </AlertDescription>
        </Alert>
      ) : null}

      <SettingsSection title="Installer">
        <SettingsBlock>
          <p className="text-[13px] leading-normal text-muted-foreground">
            Sauvegardez la base. Si <code>deploy/.env</code> fixe <code>SOLEN_VERSION</code>,
            changez-la, puis lancez sur le serveur :
          </p>
          <pre className="overflow-x-auto rounded-lg bg-background px-3 py-2.5 text-xs leading-relaxed text-foreground-2">
            {COMMANDS}
          </pre>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void copy()}>
              <Copy aria-hidden />
              Copier les commandes
            </Button>
            <Button
              variant="outline"
              nativeButton={false}
              render={<a href={RELEASES_URL} target="_blank" rel="noreferrer" />}
            >
              Toutes les notes
              <ExternalLink aria-hidden />
            </Button>
          </div>
        </SettingsBlock>
      </SettingsSection>

      {releases.slice(0, SHOWN_RELEASES).map((release) => (
        <SettingsSection
          key={release.version}
          title={`Dans la ${release.version}`}
          hint={release.date ? releaseDay(release.date) : null}
        >
          <SettingsBlock>
            <ReleaseSections notes={release} />
          </SettingsBlock>
        </SettingsSection>
      ))}
    </>
  )
}

function Check({ check }: { check: NonNullable<UpdatesView['check']> }) {
  const queryClient = useQueryClient()
  const run = useMutation({
    mutationFn: () => api<UpdatesView>('/updates/check', { method: 'POST' }),
    onSuccess: (view) => queryClient.setQueryData(updatesQuery.queryKey, view),
  })

  if (!check.enabled) {
    return (
      <p className="text-[13px] leading-normal text-muted-foreground">
        La vérification est coupée (<code>UPDATE_CHECK=false</code>). Les versions sont publiées sur{' '}
        <a
          href={RELEASES_URL}
          target="_blank"
          rel="noreferrer"
          className="text-foreground underline underline-offset-2"
        >
          GitHub
        </a>
        .
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      {run.error ? <FormMessage>{errorMessage(run.error)}</FormMessage> : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-muted-foreground">
        <span role="status">
          {check.failed
            ? 'GitHub n’a pas répondu à la dernière vérification.'
            : check.checkedAt
              ? `Vérifié le ${checkedFormat.format(new Date(check.checkedAt))}.`
              : 'Pas encore vérifié.'}
        </span>
        <Button variant="outline" size="sm" disabled={run.isPending} onClick={() => run.mutate()}>
          {run.isPending ? 'Vérification…' : 'Vérifier maintenant'}
        </Button>
      </div>
    </div>
  )
}
