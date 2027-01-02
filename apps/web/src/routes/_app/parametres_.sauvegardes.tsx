import { Alert, AlertDescription, AlertTitle } from '@repo/ui/components/alert'
import { Badge } from '@repo/ui/components/badge'
import { Button } from '@repo/ui/components/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@repo/ui/components/empty'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { CircleAlert, ExternalLink } from 'lucide-react'
import { useState } from 'react'
import { BackupIcon } from '#components/icons'
import { SettingsHeader, SettingsLayout, SettingsRow, SettingsSection } from '#components/settings'
import { BACKUP_GUIDE_URL, backupsQuery, type BackupRun, type BackupsView } from '#lib/backups'
import { formatSize } from '#lib/files'

export const Route = createFileRoute('/_app/parametres_/sauvegardes')({
  staticData: { title: 'Paramètres' },
  beforeLoad: ({ context }) => {
    if (context.me.role !== 'admin') throw redirect({ to: '/' })
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(backupsQuery),
  head: () => ({ meta: [{ title: 'Sauvegardes · Paramètres · Solen' }] }),
  component: BackupSettings,
})

/** Runs listed before « Voir les précédentes ». */
const SHOWN_RUNS = 5

const dateFormat = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
})
const day = (date: string) => dateFormat.format(new Date(date))

function duration({ startedAt, finishedAt }: BackupRun) {
  const seconds = Math.max(1, Math.round((Date.parse(finishedAt) - Date.parse(startedAt)) / 1000))
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`
}

function guideButton(label: string, variant: 'default' | 'outline' = 'outline') {
  return (
    <Button
      variant={variant}
      nativeButton={false}
      render={<a href={BACKUP_GUIDE_URL} target="_blank" rel="noreferrer" />}
    >
      {label}
      <ExternalLink aria-hidden />
    </Button>
  )
}

/** Whether the installation is backed up off the server (ADR 0012). Read only. */
function BackupSettings() {
  const { me } = Route.useRouteContext()
  const { data } = useQuery(backupsQuery)
  if (!data) return null

  return (
    <SettingsLayout me={me}>
      <SettingsHeader
        title="Sauvegardes"
        description="La base et les fichiers, chiffrés et envoyés chaque nuit sur une autre machine."
      />
      {data.health === 'off' ? (
        <NotSetUp />
      ) : (
        <>
          <Warning view={data} />
          <State view={data} />
          {data.runs.length > 0 ? <History runs={data.runs} /> : null}
        </>
      )}
    </SettingsLayout>
  )
}

function NotSetUp() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <BackupIcon />
        </EmptyMedia>
        <EmptyTitle>Vos données ne sont pas sauvegardées hors du serveur</EmptyTitle>
        <EmptyDescription>
          Si ce serveur tombe ou est effacé, les projets et leurs fichiers sont perdus. La
          sauvegarde se règle sur le serveur : il faut une autre machine accessible en SFTP.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>{guideButton('Ouvrir le guide', 'default')}</EmptyContent>
    </Empty>
  )
}

/** What needs an administrator: the last run failed, or none has run lately. */
function Warning({ view }: { view: BackupsView }) {
  if (view.health === 'ok' || view.runs.length === 0) return null
  const failed = view.health === 'failed'
  return (
    <Alert variant="warning">
      <CircleAlert />
      <AlertTitle>
        {failed ? 'La dernière sauvegarde a échoué' : 'La sauvegarde ne tourne plus'}
      </AlertTitle>
      <AlertDescription>
        {failed
          ? 'La raison est dans l’historique ci-dessous.'
          : 'Vérifiez la tâche planifiée sur le serveur.'}
      </AlertDescription>
    </Alert>
  )
}

const EXTERNAL = { s3: 'un stockage compatible S3', webdav: 'un serveur WebDAV' } as const

const STATUS = {
  ok: 'À jour',
  failed: 'En échec',
  silent: 'Arrêtée',
} as const

function State({ view }: { view: BackupsView }) {
  const last = view.runs[0]
  const success = view.runs.find((run) => run.succeeded)
  const { keep } = view

  return (
    <SettingsSection
      title="État"
      after={
        view.externalFiles ? (
          <Alert variant="warning" role="note">
            <CircleAlert />
            <AlertTitle>Vos fichiers ne sont pas dans cette sauvegarde</AlertTitle>
            <AlertDescription>
              Ils sont rangés sur {EXTERNAL[view.externalFiles]} : protégez-les chez ce fournisseur.
              Seule la base est envoyée.
            </AlertDescription>
          </Alert>
        ) : null
      }
    >
      <SettingsRow
        title={
          success ? `Dernière réussie le ${day(success.finishedAt)}` : 'Aucune sauvegarde réussie'
        }
        description={
          success?.sizeBytes
            ? `${formatSize(success.sizeBytes)} sauvegardés`
            : last
              ? 'Le détail est dans l’historique.'
              : 'La première apparaîtra ici après son envoi.'
        }
        control={
          last && view.health !== 'off' ? (
            <Badge variant={view.health === 'ok' ? 'success' : 'destructive'}>
              {STATUS[view.health]}
            </Badge>
          ) : (
            <Badge variant="secondary">En attente</Badge>
          )
        }
      />
      <SettingsRow
        title="Destination"
        description={view.host ? `SFTP · ${view.host}` : 'Réglée sur le serveur'}
        control={guideButton('Guide')}
      />
      <SettingsRow
        title="Conservation"
        description={`Les ${keep.daily} derniers jours, ${keep.weekly} semaines et ${keep.monthly} mois. Un élément supprimé reste dans les sauvegardes pendant cette durée.`}
      />
    </SettingsSection>
  )
}

function History({ runs }: { runs: BackupRun[] }) {
  const [all, setAll] = useState(false)
  const hidden = runs.length - SHOWN_RUNS

  return (
    <SettingsSection
      title="Historique"
      after={
        hidden > 0 ? (
          <Button variant="ghost" size="sm" className="self-start" onClick={() => setAll(!all)}>
            {all ? 'Réduire' : `Voir les ${hidden} précédentes`}
          </Button>
        ) : null
      }
    >
      {(all ? runs : runs.slice(0, SHOWN_RUNS)).map((run) => (
        <Run key={run.id} run={run} />
      ))}
    </SettingsSection>
  )
}

function Run({ run }: { run: BackupRun }) {
  const [open, setOpen] = useState(false)
  const size = run.sizeBytes ? `${formatSize(run.sizeBytes)} · ` : ''

  return (
    <SettingsRow
      title={day(run.finishedAt)}
      description={`${run.succeeded ? 'Réussie' : 'Échec'} · ${size}${duration(run)}`}
      control={
        run.error ? (
          <Button variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Masquer l’erreur' : 'Voir l’erreur'}
          </Button>
        ) : null
      }
    >
      {open ? (
        <pre className="mt-3 max-h-60 overflow-auto rounded-lg bg-background px-3 py-2.5 text-xs leading-relaxed whitespace-pre-wrap text-foreground-2">
          {run.error}
        </pre>
      ) : null}
    </SettingsRow>
  )
}
