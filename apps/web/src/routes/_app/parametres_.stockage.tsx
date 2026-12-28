import { Alert, AlertDescription } from '@repo/ui/components/alert'
import { Badge } from '@repo/ui/components/badge'
import { Button } from '@repo/ui/components/button'
import { Progress } from '@repo/ui/components/progress'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'
import { StorageIcon } from '#components/icons'
import { ProjectMark } from '#components/project-mark'
import { SettingsHeader, SettingsLayout, SettingsRow, SettingsSection } from '#components/settings'
import { StorageChangeDialog } from '#components/storage-change-dialog'
import { StorageUsage } from '#components/storage-usage'
import { formatSize } from '#lib/files'
import { DRIVER_LABELS, locationOf, storageQuery, type StorageView } from '#lib/storage'

export const Route = createFileRoute('/_app/parametres_/stockage')({
  staticData: { title: 'Paramètres' },
  beforeLoad: ({ context }) => {
    if (context.me.role !== 'admin') throw redirect({ to: '/' })
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(storageQuery),
  head: () => ({ meta: [{ title: 'Stockage · Paramètres · Solen' }] }),
  component: StorageSettings,
})

/**
 * Where the organization's files live and how much room they take (ADR
 * 0007). The host may impose a storage in the .env; else an admin picks one, and the
 * files already stored are moved by the worker, with their progress shown here.
 */
function StorageSettings() {
  const { me } = Route.useRouteContext()
  const { data: view } = useQuery(storageQuery)
  const [changing, setChanging] = useState(false)
  if (!view) return null

  const migrating = view.status === 'migrating'
  const { progress, disk } = view
  const share = progress.totalBytes > 0 ? (progress.bytes / progress.totalBytes) * 100 : 0

  return (
    <SettingsLayout me={me}>
      <SettingsHeader
        title="Stockage"
        description="Où sont rangés les fichiers des projets, et combien de place il reste."
      />

      <StorageUsage view={view} />
      {disk?.nearlyFull ? (
        <Alert variant="warning" role="note" className="-mt-4">
          <AlertDescription>
            Le disque du serveur est occupé à{' '}
            {Math.round(((disk.totalBytes - disk.freeBytes) / disk.totalBytes) * 100)} % : il reste{' '}
            {formatSize(disk.freeBytes)}. Libérez de la place, en commençant par les fichiers les
            plus lourds, ou passez à un autre emplacement avant qu’il ne soit plein.
          </AlertDescription>
        </Alert>
      ) : null}

      {migrating ? (
        <SettingsSection
          title="Déplacement des fichiers"
          after={
            <Alert variant="warning" role="status">
              <AlertDescription>
                Les dépôts et les modifications de fichiers sont suspendus jusqu’à la fin de la
                copie. Les fichiers restent lisibles.
              </AlertDescription>
            </Alert>
          }
        >
          <SettingsRow
            title={`Vers : ${view.target?.driver ? DRIVER_LABELS[view.target.driver] : 'le nouvel emplacement'}`}
            description="Chaque fichier est copié, puis comparé à son empreinte avant la bascule."
            control={
              <span className="text-sm text-foreground-2 tabular-nums">
                {progress.files} / {progress.totalFiles} fichiers
              </span>
            }
          >
            <Progress value={share} aria-label="Progression du déplacement" className="mt-3.5" />
          </SettingsRow>
        </SettingsSection>
      ) : null}

      <SettingsSection
        title="Emplacement"
        after={
          <>
            {view.managedByEnv ? (
              <Alert role="note">
                <AlertDescription>
                  L’emplacement est défini par le fichier .env de l’hébergeur : il ne se change pas
                  ici.
                </AlertDescription>
              </Alert>
            ) : null}
            {view.error ? (
              <Alert variant="destructive" role="alert">
                <AlertDescription>
                  Le dernier déplacement s’est arrêté : {view.error} L’ancien emplacement est resté
                  en place, sans rien perdre.
                </AlertDescription>
              </Alert>
            ) : null}
          </>
        }
      >
        <Location view={view} onChange={() => setChanging(true)} />
      </SettingsSection>

      <SettingsSection title="Règles">
        <SettingsRow
          title="Versions conservées par fichier"
          description="Pour l’instant, toutes les versions sont gardées."
          control={
            <Button variant="outline" disabled className="min-w-32 justify-between">
              Toutes
            </Button>
          }
        />
        <SettingsRow
          title="Taille maximale d’un fichier"
          description="Fixée par l’hébergeur. Au-delà, gardez le fichier sur le NAS et ajoutez un lien."
          control={
            <span className="text-sm font-medium tabular-nums">
              {formatSize(view.maxFileBytes)}
            </span>
          }
        />
        <SettingsRow
          title="Prévenir les administrateurs"
          description="Par e-mail et sur Slack, une fois le seuil dépassé."
          control={
            <Button variant="outline" disabled className="min-w-32 justify-between">
              à 80 %
            </Button>
          }
        />
      </SettingsSection>

      {view.heaviest.length > 0 ? (
        <SettingsSection
          title="Fichiers les plus lourds"
          hint="Pour libérer de la place, commencez par eux"
        >
          {view.heaviest.map((file) => (
            <div key={file.id} className="flex items-center gap-6 px-5 py-2.5">
              <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]">{file.name}</span>
              <span className="hidden w-[170px] items-center gap-1.5 text-xs text-muted-foreground sm:flex">
                <ProjectMark
                  projectId={file.projectId}
                  name={file.projectName}
                  className="size-4"
                />
                <span className="truncate">{file.projectName}</span>
              </span>
              <span className="hidden w-[90px] text-xs text-muted-foreground sm:block">
                {file.versions} version{file.versions > 1 ? 's' : ''}
              </span>
              <span className="w-16 text-right text-[13px] tabular-nums">
                {formatSize(file.bytes)}
              </span>
            </div>
          ))}
        </SettingsSection>
      ) : null}

      <StorageChangeDialog view={view} open={changing} onOpenChange={setChanging} />
    </SettingsLayout>
  )
}

/** Health of the place, in one word. */
function health(view: StorageView) {
  if (view.status === 'migrating') return { label: 'Déplacement en cours', tone: 'info' } as const
  if (view.disk?.nearlyFull) return { label: 'Presque plein', tone: 'warning' } as const
  return { label: 'Sain', tone: 'success' } as const
}

const PILL = {
  success: 'bg-success/14 text-success-soft',
  warning: 'bg-warning/14 text-warning-soft',
  info: 'bg-info/14 text-info-soft',
} as const
const DOT = { success: 'bg-success', warning: 'bg-warning', info: 'bg-info' } as const

function Location({ view, onChange }: { view: StorageView; onChange: () => void }) {
  const { label, tone } = health(view)

  async function copy() {
    try {
      await navigator.clipboard.writeText(view.path)
      toast.success('Chemin copié.')
    } catch {
      toast.error('Impossible de copier : sélectionnez le chemin à la main.')
    }
  }

  return (
    <div className="flex items-start gap-6 px-5 py-[18px]">
      <StorageIcon className="mt-0.5 size-5 flex-none text-foreground-2" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2.5">
          <span className="text-sm font-medium">{DRIVER_LABELS[view.driver]}</span>
          <Badge className={PILL[tone]}>
            <i aria-hidden className={`size-1.5 rounded-full ${DOT[tone]}`} />
            {label}
          </Badge>
        </div>
        <div className="mt-1 text-[13px] text-muted-foreground">{locationOf(view)}</div>
        <div className="mt-3 flex items-center gap-2 rounded-lg border bg-background py-2 pr-2 pl-3">
          <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-foreground-2">
            {view.path}
          </span>
          <Button variant="outline" size="sm" onClick={copy}>
            Copier
          </Button>
        </div>
        <div className="mt-2 text-xs text-muted-foreground">
          Les fichiers y sont rangés par projet et restent lisibles sans Solen.
        </div>
      </div>
      {view.managedByEnv ? null : (
        <Button variant="outline" disabled={view.status === 'migrating'} onClick={onChange}>
          Changer d’emplacement
        </Button>
      )}
    </div>
  )
}
