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
} from '@repo/ui/components/alert-dialog'
import { Button } from '@repo/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { RadioGroup, RadioGroupItem } from '@repo/ui/components/radio-group'
import { Switch } from '@repo/ui/components/switch'
import { TextField } from '@repo/ui/components/text-field'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { FormMessage } from '#components/auth-shell'
import { api } from '#lib/api'
import { formatSize } from '#lib/files'
import { errorMessage } from '#lib/messages'
import {
  bodyOf,
  DRIVER_HINTS,
  DRIVER_LABELS,
  formFor,
  isFilled,
  STORAGE_KEY,
  testFailureMessage,
  type StorageDriver,
  type StorageForm,
  type StorageView,
  type TestResult,
} from '#lib/storage'

const DRIVERS: StorageDriver[] = ['local', 's3', 'webdav']

/**
 * Changing where the files of the organization live (ADR 0007), in the steps of
 * the sign-in providers' form: the destination, how to reach it, a test with the
 * real server. Nothing changes before the test passes; with files already stored,
 * the worker copies them all and checks each one before the switch.
 */
export function StorageChangeDialog({
  view,
  open,
  onOpenChange,
}: {
  view: StorageView
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        {/* Remounted at each opening: a fresh form. */}
        {open ? <ChangeForm view={view} onDone={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="flex gap-3.5" aria-label={title}>
      <div
        aria-hidden
        className="flex size-6 flex-none items-center justify-center rounded-full border bg-secondary text-xs font-semibold text-foreground-2"
      >
        {n}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <h3 className="text-sm font-medium">{title}</h3>
        {children}
      </div>
    </section>
  )
}

function ChangeForm({ view, onDone }: { view: StorageView; onDone: () => void }) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState<StorageForm>(() => formFor(view.driver, view))
  const [tested, setTested] = useState<TestResult | null>(null)
  const [confirming, setConfirming] = useState(false)
  const files = view.usage.files
  const remote = form.driver !== 'local'
  const keepsSecret = view.hasSecret && view.driver === form.driver

  /** Any change invalidates the last test: what was tested is no longer what will be used. */
  function edit(next: StorageForm) {
    setForm(next)
    setTested(null)
  }
  function choose(driver: StorageDriver) {
    if (driver !== form.driver) edit(formFor(driver, view))
  }
  const set =
    <K extends string>(key: K) =>
    (value: string | boolean) =>
      edit({ ...form, [key]: value } as StorageForm)

  const test = useMutation({
    mutationFn: () =>
      api<TestResult>('/organization/storage/test', { method: 'POST', body: bodyOf(form) }),
    onSuccess: setTested,
    onError: (error) => toast.error(errorMessage(error)),
  })

  const activate = useMutation({
    mutationFn: () => api('/organization/storage', { method: 'POST', body: bodyOf(form) }),
    onSuccess: () => {
      toast.success(
        files === 0
          ? `Les fichiers iront sur : ${DRIVER_LABELS[form.driver].toLowerCase()}.`
          : 'Déplacement lancé : vous pouvez suivre sa progression ici.',
      )
      onDone()
    },
    onError: (error) => toast.error(errorMessage(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: STORAGE_KEY }),
  })

  const filled = isFilled(form, view)
  const ready = !remote || tested?.ok === true
  const sameAsCurrent = form.driver === view.driver && form.driver === 'local'

  function submit() {
    if (!filled || !ready || sameAsCurrent) return
    if (files > 0) setConfirming(true)
    else activate.mutate()
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Changer d’emplacement</DialogTitle>
        <DialogDescription>
          Les fichiers gardent la même arborescence, lisible sans Ariane, où qu’ils soient rangés.
        </DialogDescription>
      </DialogHeader>

      <form
        className="flex flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <Step n={1} title="Où vont les fichiers ?">
          <RadioGroup
            aria-label="Stockage"
            value={form.driver}
            onValueChange={(value) => choose(value as StorageDriver)}
            className="grid-cols-1 gap-2 sm:grid-cols-3"
          >
            {DRIVERS.map((driver) => (
              <label
                key={driver}
                className="flex cursor-pointer flex-col gap-2 rounded-xl border bg-card p-3 text-sm has-data-checked:border-ring has-data-checked:bg-ring/8"
              >
                <RadioGroupItem value={driver} />
                <span className="font-medium">{DRIVER_LABELS[driver]}</span>
                <span className="text-xs text-muted-foreground">{DRIVER_HINTS[driver]}</span>
              </label>
            ))}
          </RadioGroup>
        </Step>

        {form.driver === 's3' ? (
          <Step n={2} title="Comment y accéder ?">
            <TextField
              label="Adresse du serveur"
              placeholder="https://s3.gra.io.cloud.ovh.net"
              value={form.endpoint}
              onChange={(event) => set('endpoint')(event.target.value)}
              autoComplete="off"
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label="Bucket"
                value={form.bucket}
                onChange={(event) => set('bucket')(event.target.value)}
                autoComplete="off"
              />
              <TextField
                label="Région"
                value={form.region}
                onChange={(event) => set('region')(event.target.value)}
                autoComplete="off"
              />
              <TextField
                label="Clé d’accès"
                value={form.accessKeyId}
                onChange={(event) => set('accessKeyId')(event.target.value)}
                autoComplete="off"
              />
              <TextField
                label="Clé secrète"
                type="password"
                hint="Chiffrée sur votre serveur : personne ne pourra la relire, même un administrateur."
                value={form.secretAccessKey}
                placeholder={keepsSecret ? 'Laisser vide pour garder la clé actuelle' : undefined}
                onChange={(event) => set('secretAccessKey')(event.target.value)}
                autoComplete="off"
              />
            </div>
            <TextField
              label="Dossier dans le bucket (facultatif)"
              value={form.prefix}
              onChange={(event) => set('prefix')(event.target.value)}
              autoComplete="off"
            />
            <div className="flex items-center justify-between gap-4 text-sm">
              <div>
                <div id="path-style" className="font-medium">
                  Adresses par chemin
                </div>
                <div className="text-[13px] text-muted-foreground">
                  Nécessaire pour MinIO, OVH et la plupart des serveurs compatibles ; à couper pour
                  AWS.
                </div>
              </div>
              <Switch
                aria-labelledby="path-style"
                checked={form.forcePathStyle}
                onCheckedChange={set('forcePathStyle')}
              />
            </div>
          </Step>
        ) : null}

        {form.driver === 'webdav' ? (
          <Step n={2} title="Comment y accéder ?">
            <TextField
              label="Adresse du partage"
              placeholder="https://cloud.exemple.fr/remote.php/dav/files/ariane"
              value={form.url}
              onChange={(event) => set('url')(event.target.value)}
              autoComplete="off"
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label="Identifiant"
                value={form.username}
                onChange={(event) => set('username')(event.target.value)}
                autoComplete="off"
              />
              <TextField
                label="Mot de passe"
                type="password"
                hint="Chiffré sur votre serveur : personne ne pourra le relire, même un administrateur."
                value={form.password}
                placeholder={
                  keepsSecret ? 'Laisser vide pour garder le mot de passe actuel' : undefined
                }
                onChange={(event) => set('password')(event.target.value)}
                autoComplete="off"
              />
            </div>
            <TextField
              label="Dossier dans le partage (facultatif)"
              value={form.prefix}
              onChange={(event) => set('prefix')(event.target.value)}
              autoComplete="off"
            />
          </Step>
        ) : null}

        {remote ? (
          <Step n={3} title="Testez avec le vrai serveur">
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                disabled={!filled || test.isPending}
                onClick={() => test.mutate()}
              >
                {test.isPending ? 'Test en cours…' : 'Tester'}
              </Button>
              <span className="text-[13px] text-muted-foreground">
                Ariane écrit un petit fichier, le relit, puis le supprime.
              </span>
            </div>
            {tested?.ok ? (
              <FormMessage tone="success">
                Le stockage répond : écriture, lecture et suppression réussies.
              </FormMessage>
            ) : null}
            {tested && !tested.ok ? <FormMessage>{testFailureMessage(tested)}</FormMessage> : null}
          </Step>
        ) : null}

        {files > 0 && !sameAsCurrent ? (
          <Alert variant="warning" role="note">
            <AlertDescription>
              Les {files} fichiers déjà rangés ({formatSize(view.usage.bytes)}) seront copiés puis
              vérifiés un à un. Pendant la copie, personne ne peut déposer ni modifier de fichier ;
              l’ancien stockage n’est jamais vidé.
            </AlertDescription>
          </Alert>
        ) : null}

        <p className="text-[13px] text-muted-foreground">
          Vous préférez le fichier .env ? Les variables STORAGE_DRIVER, S3_* et WEBDAV_* sont
          décrites dans .env.example ; elles s’imposent alors à toutes les organisations.
        </p>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onDone}>
            Annuler
          </Button>
          <Button type="submit" disabled={!filled || !ready || sameAsCurrent || activate.isPending}>
            {files > 0 ? 'Déplacer les fichiers' : 'Activer'}
          </Button>
        </DialogFooter>
      </form>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Déplacer {files} fichier{files > 1 ? 's' : ''} vers « {DRIVER_LABELS[form.driver]} » ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Pendant la copie, les dépôts et les modifications de fichiers sont suspendus pour
              toute l’organisation ; la lecture continue. Les fichiers restent aussi sur l’ancien
              stockage, que vous pourrez vider vous-même une fois rassuré.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirming(false)
                activate.mutate()
              }}
            >
              Lancer le déplacement
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
