import { Button } from '@repo/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import { Field, FieldLabel } from '@repo/ui/components/field'
import { Textarea } from '@repo/ui/components/textarea'
import { Link } from '@tanstack/react-router'
import { ChevronDown } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
import {
  draftLabel,
  pendingVersion,
  useVersionActions,
  versionLine,
  versionName,
  type Versions,
} from '#lib/document-versions'

const specLink = (projectId: string, version?: string) => ({
  to: '/projets/$projectId/cahier-des-charges' as const,
  params: { projectId },
  search: version ? { version } : {},
})

/** "v2 · brouillon": the working text, and the versions to read again. */
export function VersionMenu({ projectId, data }: { projectId: string; data: Versions }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
        {draftLabel(data)}
        <ChevronDown aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-80">
        <DropdownMenuGroup>
          <DropdownMenuItem render={<Link {...specLink(projectId)} />}>
            Texte en cours
          </DropdownMenuItem>
          {data.versions.map((version) => (
            <DropdownMenuItem
              key={version.id}
              render={<Link {...specLink(projectId, version.id)} />}
              className="flex-col items-start gap-0.5"
            >
              <span>{versionName(version)}</span>
              <span className="text-xs text-muted-foreground">{versionLine(version)}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * "Demander la validation": photographs the text and its documents for the approvers.
 * Without anyone else to decide, the manager validates in the same window.
 */
export function RequestValidation({
  projectId,
  data,
  saving,
}: {
  projectId: string
  data: Versions
  /** Keystrokes still on their way: wait before photographing. */
  saving: boolean
}) {
  const { request } = useVersionActions(projectId)
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState('')
  const id = useId()
  const pending = pendingVersion(data)

  if (pending) {
    return (
      <Button size="sm" nativeButton={false} render={<Link {...specLink(projectId, pending.id)} />}>
        {pending.canDecide ? 'Examiner la demande' : 'Validation en attente'}
      </Button>
    )
  }
  if (!data.canRequest) return null

  const label = data.direct ? 'Valider le cahier des charges' : 'Demander la validation'
  const blocked = data.blank
    ? 'Écrivez le texte ou ajoutez un document de référence'
    : !data.changed
      ? 'Rien n’a changé depuis la dernière version validée'
      : null

  function submit(event: FormEvent) {
    event.preventDefault()
    request.mutate(
      { message, ...(data.direct ? { decision: 'approve' as const } : {}) },
      {
        onSuccess: () => {
          setOpen(false)
          setMessage('')
        },
      },
    )
  }

  return (
    <>
      <span title={blocked ?? undefined}>
        <Button size="sm" disabled={Boolean(blocked) || saving} onClick={() => setOpen(true)}>
          {label}
        </Button>
      </span>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{label}</DialogTitle>
            <DialogDescription>
              {data.direct
                ? 'Personne d’autre ne valide sur ce projet : le texte et les documents de référence sont figés tels qu’ils sont maintenant.'
                : 'Les valideurs jugent le texte et les documents de référence tels qu’ils sont maintenant. Vous pouvez continuer à écrire.'}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="flex flex-col gap-4">
            <Field>
              <FieldLabel htmlFor={id}>
                {data.direct ? 'Commentaire (facultatif)' : 'Message aux valideurs (facultatif)'}
              </FieldLabel>
              <Textarea
                id={id}
                value={message}
                maxLength={2000}
                onChange={(event) => setMessage(event.target.value)}
              />
            </Field>
            <DialogFooter>
              <Button type="submit" disabled={request.isPending}>
                {data.direct ? 'Valider' : 'Envoyer la demande'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
