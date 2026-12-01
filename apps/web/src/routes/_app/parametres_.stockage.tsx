import { Alert, AlertDescription } from '@repo/ui/components/alert'
import { Button } from '@repo/ui/components/button'
import { Progress } from '@repo/ui/components/progress'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { useState } from 'react'
import { StorageIcon } from '#components/icons'
import { SettingsHeader, SettingsLayout, SettingsRow, SettingsSection } from '#components/settings'
import { StorageChangeDialog } from '#components/storage-change-dialog'
import { formatSize } from '#lib/files'
import { DRIVER_LABELS, locationOf, storageQuery } from '#lib/storage'

export const Route = createFileRoute('/_app/parametres_/stockage')({
  staticData: { title: 'Paramètres' },
  beforeLoad: ({ context }) => {
    if (context.me.role !== 'admin') throw redirect({ to: '/' })
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(storageQuery),
  head: () => ({ meta: [{ title: 'Stockage · Paramètres · Ariane' }] }),
  component: StorageSettings,
})

/**
 * Where the organization's files live (ADR 0007; cahier des charges: "choisi dans
 * l'administration"). The host may impose one in the .env; else an admin picks,
 * and the files already stored are moved by the worker, with their progress shown here.
 */
function StorageSettings() {
  const { me } = Route.useRouteContext()
  const { data: view } = useQuery(storageQuery)
  const [changing, setChanging] = useState(false)
  if (!view) return null

  const migrating = view.status === 'migrating'
  const { progress, usage, disk } = view
  const share = progress.totalBytes > 0 ? (progress.bytes / progress.totalBytes) * 100 : 0

  return (
    <SettingsLayout me={me}>
      <SettingsHeader
        title="Stockage"
        description="Où sont rangés les fichiers des projets. Ils gardent la même arborescence, lisible sans Ariane, où qu’ils soient."
      />

      <SettingsSection
        title="Stockage actuel"
        after={
          <>
            {view.managedByEnv ? (
              <Alert role="note">
                <AlertDescription>
                  Le stockage est défini par le fichier .env de l’hébergeur : il ne se change pas
                  ici.
                </AlertDescription>
              </Alert>
            ) : null}
            {disk?.nearlyFull ? (
              <Alert variant="warning" role="note">
                <AlertDescription>
                  Le disque du serveur est occupé à{' '}
                  {Math.round(((disk.totalBytes - disk.freeBytes) / disk.totalBytes) * 100)} % : il
                  reste {formatSize(disk.freeBytes)}. Libérez de la place ou passez à un autre
                  stockage avant qu’il ne soit plein.
                </AlertDescription>
              </Alert>
            ) : null}
            {view.error ? (
              <Alert variant="destructive" role="alert">
                <AlertDescription>
                  Le dernier déplacement s’est arrêté : {view.error} L’ancien stockage est resté en
                  place, sans rien perdre.
                </AlertDescription>
              </Alert>
            ) : null}
          </>
        }
      >
        <SettingsRow
          icon={<StorageIcon />}
          title={DRIVER_LABELS[view.driver]}
          description={locationOf(view)}
          control={
            view.managedByEnv ? null : (
              <Button variant="outline" disabled={migrating} onClick={() => setChanging(true)}>
                Changer de stockage
              </Button>
            )
          }
        />
        <SettingsRow
          title="Espace utilisé"
          description={
            disk
              ? `Le disque du serveur offre ${formatSize(disk.totalBytes)} ; il en reste ${formatSize(disk.freeBytes)}.`
              : 'Toutes les versions des fichiers, corbeille comprise.'
          }
          control={
            <span className="text-sm text-foreground-2 tabular-nums">
              {usage.files} fichier{usage.files > 1 ? 's' : ''} · {formatSize(usage.bytes)}
            </span>
          }
        />
      </SettingsSection>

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
            title={`Vers : ${view.target?.driver ? DRIVER_LABELS[view.target.driver] : 'le nouveau stockage'}`}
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

      <StorageChangeDialog view={view} open={changing} onOpenChange={setChanging} />
    </SettingsLayout>
  )
}
