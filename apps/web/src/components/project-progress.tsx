import { decidingApprovers } from '@repo/core'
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
import { Button, buttonVariants } from '@repo/ui/components/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { Field, FieldDescription, FieldLabel } from '@repo/ui/components/field'
import { Input } from '@repo/ui/components/input'
import { Popover, PopoverContent, PopoverTrigger } from '@repo/ui/components/popover'
import { Textarea } from '@repo/ui/components/textarea'
import { cn } from '@repo/ui/lib/utils'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Check, Hourglass, Link2, ListChecks, Plus } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { UserAvatar } from '#components/user-avatar'
import { WaivePopover } from '#components/waive-popover'
import { useGateActions } from '#lib/gate-actions'
import {
  canDecideOn,
  canDrive,
  canRequest,
  canWithdraw,
  validatesDirectly,
  currentPhase,
  gateApproverIds,
  gateTitle,
  pendingGate,
  personName,
  type Viewer,
} from '#lib/gates'
import { daysBetween, formatDay, type Criterion, type Gate, type Project } from '#lib/projects'
import { tasksQuery } from '#lib/tasks'

const day = (iso: string) => formatDay(iso.slice(0, 10))

/**
 * Where the project stands in its life cycle (ADR 0004), and the next step:
 * start it, ask for a validation, check the criteria of the current phase,
 * close it. On the project page, above the work.
 */
export function ProjectProgress({
  project,
  viewer,
  onEditPhases,
}: {
  project: Project
  viewer: Viewer
  /** Opens the phases panel (criteria and approvers are set there). */
  onEditPhases?: () => void
}) {
  const actions = useGateActions(project, viewer.userId)
  const drive = canDrive(viewer, project)
  const pending = pendingGate(project)
  // Who moves the project on (ADR 0004): the team asks, someone else decides; with
  // no one else to decide, the manager validates directly.
  const asks = canRequest(viewer, project)
  const direct = validatesDirectly(viewer, project)

  if (project.status === 'closed') return <ClosedCard project={project} />

  if (project.status === 'draft' || project.status === 'approved') {
    const lastLaunch = project.gates.find((g) => g.kind === 'launch' && g.status !== 'cancelled')
    return (
      <Card
        title={project.status === 'approved' ? 'Lancement approuvé' : 'Démarrer le projet'}
        description={
          project.status === 'approved'
            ? 'La direction a approuvé le lancement. Démarrez quand l’équipe est prête : la première phase s’ouvre.'
            : project.launchApproval
              ? 'Votre organisation fait approuver chaque lancement par la direction. Ensuite, la première phase s’ouvre.'
              : 'Quand l’équipe et les phases sont prêtes, démarrez : la première phase s’ouvre.'
        }
      >
        {pending ? (
          <PendingBanner
            project={project}
            gate={pending}
            viewer={viewer}
            onCancel={() => actions.cancel(pending)}
          />
        ) : (
          <>
            {lastLaunch?.status === 'rejected' && project.status === 'draft' ? (
              <Refusal project={project} gate={lastLaunch} />
            ) : null}
            {drive ? (
              <Footer>
                {project.phases.length === 0 ? (
                  <span className="text-[13px] text-muted-foreground">
                    Ajoutez au moins une phase pour démarrer.
                  </span>
                ) : null}
                {project.status === 'draft' && project.launchApproval ? (
                  <RequestButton
                    label="Demander le lancement"
                    title="Demander le lancement"
                    onRequest={actions.request}
                  />
                ) : (
                  <Button disabled={project.phases.length === 0} onClick={actions.start}>
                    Démarrer le projet
                  </Button>
                )}
              </Footer>
            ) : null}
          </>
        )}
      </Card>
    )
  }

  if (project.status === 'acceptance') {
    const accepted = project.gates.find(
      (g) =>
        g.kind === 'acceptance' &&
        (g.status === 'approved' || g.status === 'approved_with_reservations'),
    )
    const lastAcceptance = project.gates.find(
      (g) => g.kind === 'acceptance' && g.status !== 'cancelled',
    )
    const approvers = gateApproverIds(project, { kind: 'acceptance', phaseId: null })
    return (
      <Card
        title={accepted ? 'Recette validée' : 'Recette du projet'}
        description={
          accepted
            ? 'Le résultat est accepté. Clôturez le projet pour l’archiver, avec son bilan.'
            : 'Toutes les phases sont terminées. La recette vérifie le résultat avant la clôture.'
        }
        aside={accepted ? null : <Approvers project={project} ids={approvers} viewer={viewer} />}
      >
        <Reservations project={project} phaseId={null} drive={drive} onLift={actions.lift} />
        {pending ? (
          <PendingBanner
            project={project}
            gate={pending}
            viewer={viewer}
            onCancel={() => actions.cancel(pending)}
          />
        ) : (
          <>
            {!accepted && lastAcceptance?.status === 'rejected' ? (
              <Refusal project={project} gate={lastAcceptance} />
            ) : null}
            {accepted ? (
              drive ? (
                <Footer>
                  <CloseButton project={project} onClose={actions.close} />
                </Footer>
              ) : null
            ) : direct ? (
              <Footer>
                <ValidateButton
                  label="Valider la recette"
                  title="Valider la recette"
                  onValidate={actions.validate}
                />
              </Footer>
            ) : asks ? (
              <Footer>
                <RequestButton
                  label="Demander la recette"
                  title="Demander la recette"
                  description={requestNote(approvers)}
                  onRequest={actions.request}
                />
              </Footer>
            ) : null}
          </>
        )}
      </Card>
    )
  }

  // In progress: the current phase and its exit criteria (Projet mockup).
  const phase = currentPhase(project)
  if (!phase) return null
  const done = phase.criteria.filter((c) => c.status !== 'unchecked').length
  const lastForPhase = project.gates.find((g) => g.phaseId === phase.id && g.status !== 'cancelled')
  const canCheck = project.myRole !== null && project.myRole !== 'guest'
  const deciding = pending ? canDecideOn(viewer, project, pending) : false

  return (
    <Card
      title={`Pour sortir de ${phase.name}`}
      description="Les critères de sortie, cochés avec leur preuve, ou levés par qui valide."
      aside={
        phase.criteria.length > 0 ? (
          <span
            className={cn(
              'num text-[13px] font-semibold',
              done === phase.criteria.length ? 'text-success-soft' : 'text-muted-foreground',
            )}
          >
            {done} sur {phase.criteria.length}
          </span>
        ) : null
      }
    >
      {phase.criteria.length === 0 ? (
        <div className="flex flex-wrap items-center gap-3 border-t px-[18px] py-4 text-[13px] text-muted-foreground">
          <span className="flex-1">Pas encore de critère : une phase se valide sur preuve.</span>
          {drive && onEditPhases ? (
            <Button variant="outline" size="sm" onClick={onEditPhases}>
              <Plus aria-hidden />
              Ajouter des critères
            </Button>
          ) : null}
        </div>
      ) : (
        <ul aria-label={`Critères de sortie de ${phase.name}`}>
          {phase.criteria.map((criterion) => (
            <CriterionRow
              key={criterion.id}
              project={project}
              criterion={criterion}
              viewer={viewer}
              editable={canCheck && !deciding}
              onCheck={(evidenceUrl) => actions.check(phase, criterion, evidenceUrl)}
              onUncheck={() => actions.uncheck(phase, criterion)}
              // Validating directly, the manager lifts what will not be checked.
              onWaive={
                direct && !pending ? (reason) => actions.waive(phase, criterion, reason) : undefined
              }
            />
          ))}
        </ul>
      )}
      <Reservations project={project} phaseId={phase.id} drive={drive} onLift={actions.lift} />
      {pending ? (
        <PendingBanner
          project={project}
          gate={pending}
          viewer={viewer}
          onCancel={() => actions.cancel(pending)}
        />
      ) : (
        <>
          {lastForPhase?.status === 'rejected' ? (
            <Refusal project={project} gate={lastForPhase} />
          ) : null}
          <Footer>
            <Approvers
              project={project}
              ids={phase.approverIds}
              viewer={viewer}
              direct={direct}
              onAdd={onEditPhases}
            />
            {direct ? (
              <>
                {phase.criteria.length > 0 && done < phase.criteria.length ? (
                  <span className="text-[13px] text-muted-foreground">
                    Cochez ou levez chaque critère pour valider.
                  </span>
                ) : null}
                <ValidateButton
                  label="Valider la phase"
                  title={`Valider ${phase.name}`}
                  disabled={phase.criteria.length === 0 || done < phase.criteria.length}
                  onValidate={actions.validate}
                />
              </>
            ) : asks ? (
              <RequestButton
                label="Demander la validation"
                title={`Demander la validation de ${phase.name}`}
                description={requestNote(phase.approverIds.filter((id) => id !== viewer.userId))}
                disabled={phase.criteria.length === 0}
                onRequest={actions.request}
              />
            ) : null}
          </Footer>
        </>
      )}
    </Card>
  )
}

function Card({
  title,
  description,
  aside,
  children,
}: {
  title: string
  description: string
  aside?: ReactNode
  children: ReactNode
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="overflow-hidden rounded-xl border bg-card">
      <div className="flex items-start gap-4 px-[18px] pt-4 pb-3">
        <div className="min-w-0 flex-1">
          <h2 id={id} className="text-base font-semibold">
            {title}
          </h2>
          <p className="mt-1 text-[13px] text-muted-foreground">{description}</p>
        </div>
        {aside}
      </div>
      {children}
    </section>
  )
}

function Footer({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-3 border-t px-[18px] py-3">
      {children}
    </div>
  )
}

/** Who validates: avatars, the manager, or the viewer alone (who then validates directly). */
function Approvers({
  project,
  ids,
  viewer,
  direct,
  onAdd,
}: {
  project: Project
  ids: string[]
  viewer: Viewer
  /** The viewer validates directly: no one else decides. */
  direct?: boolean
  /** Opens the phases panel, where approvers are chosen. */
  onAdd?: () => void
}) {
  if (direct) {
    return (
      <span className="mr-auto flex flex-wrap items-center gap-x-2 text-[13px] text-muted-foreground">
        Personne d’autre ne valide : vous validez directement.
        {onAdd ? (
          <Button variant="link" size="sm" className="h-auto px-0 text-[13px]" onClick={onAdd}>
            Ajouter un valideur
          </Button>
        ) : null}
      </span>
    )
  }
  if (ids.length === 0) {
    return (
      <span className="mr-auto text-[13px] text-muted-foreground">
        Sans valideur : le chef de projet valide.
      </span>
    )
  }
  return (
    <span className="mr-auto flex items-center gap-2 text-[13px] text-muted-foreground">
      <span className="flex">
        {ids.map((id) => (
          <UserAvatar
            key={id}
            size="sm"
            name={personName(project, id, '')}
            image={project.members.find((m) => m.userId === id)?.image}
            className="-ml-1.5 ring-2 ring-card first:ml-0"
          />
        ))}
      </span>
      Validée par {ids.map((id) => personName(project, id, viewer.userId)).join(', ')}
    </span>
  )
}

function CriterionRow({
  project,
  criterion,
  viewer,
  editable,
  onCheck,
  onUncheck,
  onWaive,
}: {
  project: Project
  criterion: Criterion
  viewer: Viewer
  editable: boolean
  onCheck: (evidenceUrl?: string | null) => void
  onUncheck: () => void
  /** Lifts it with a reason (the manager validating directly). */
  onWaive?: (reason: string) => void
}) {
  const resolved = criterion.status !== 'unchecked'
  // The tasks that prove it: it checks itself once they are all done (ADR 0005).
  const { data: tasks } = useQuery(tasksQuery(project.id))
  const linked = tasks?.filter((task) => task.criterionId === criterion.id) ?? []
  const linkedDone = linked.filter((task) => task.status === 'done').length
  return (
    <li className="flex flex-wrap items-center gap-x-3.5 gap-y-2 border-t px-[18px] py-3">
      <button
        type="button"
        role="checkbox"
        aria-checked={resolved}
        aria-label={criterion.label}
        disabled={!editable || criterion.status === 'waived'}
        onClick={() => (resolved ? onUncheck() : onCheck())}
        className={cn(
          'flex size-[18px] flex-none items-center justify-center rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default',
          resolved
            ? 'bg-success text-background'
            : 'border-[1.5px] border-input hover:border-foreground/40',
        )}
      >
        {resolved ? <Check aria-hidden className="size-3" strokeWidth={3} /> : null}
      </button>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{criterion.label}</div>
        {resolved && criterion.resolvedAt ? (
          <div className="text-xs text-muted-foreground">
            {criterion.status === 'waived' ? 'Levé par ' : ''}
            {personName(project, criterion.resolvedBy, viewer.userId)} · {day(criterion.resolvedAt)}
            {criterion.waivedReason ? ` · ${criterion.waivedReason}` : ''}
          </div>
        ) : null}
      </div>
      {linked.length > 0 ? (
        <Link
          to="/projets/$projectId/taches"
          params={{ projectId: project.id }}
          aria-label={`${linked.length} tâche${linked.length > 1 ? 's' : ''} liée${linked.length > 1 ? 's' : ''}, ${linkedDone} terminée${linkedDone > 1 ? 's' : ''}`}
          className={cn(
            'num flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs hover:border-input',
            linkedDone === linked.length ? 'text-success-soft' : 'text-foreground-2',
          )}
        >
          <ListChecks aria-hidden className="size-3.5 flex-none" />
          {linkedDone}/{linked.length} tâche{linked.length > 1 ? 's' : ''}
        </Link>
      ) : null}
      {criterion.evidenceUrl ? (
        <a
          href={criterion.evidenceUrl}
          target="_blank"
          rel="noreferrer"
          className="flex max-w-[220px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs text-foreground-2 hover:border-input"
        >
          <Link2 aria-hidden className="size-3.5 flex-none" />
          <span className="truncate">{new URL(criterion.evidenceUrl).host}</span>
        </a>
      ) : editable && criterion.status !== 'waived' ? (
        <EvidencePopover onSave={(url) => onCheck(url)} />
      ) : null}
      {onWaive && criterion.status === 'unchecked' ? (
        <WaivePopover label={criterion.label} onWaive={onWaive} />
      ) : null}
    </li>
  )
}

/** "Ajouter une preuve": a link to the render, the pull request, the file. Checks the criterion. */
function EvidencePopover({ onSave }: { onSave: (url: string) => void }) {
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState('')
  const [error, setError] = useState<string>()
  const id = useId()
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="ghost" size="sm" className="text-muted-foreground" />}
      >
        <Link2 aria-hidden />
        Ajouter une preuve
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <form
          className="grid gap-2.5"
          onSubmit={(event) => {
            event.preventDefault()
            try {
              const parsed = new URL(url.trim())
              if (!/^https?:$/.test(parsed.protocol)) throw new Error('protocol')
            } catch {
              setError('Un lien commençant par https:// ou http://')
              return
            }
            onSave(url.trim())
            setOpen(false)
            setUrl('')
            setError(undefined)
          }}
        >
          <Field data-invalid={error ? true : undefined}>
            <FieldLabel htmlFor={id}>Lien vers la preuve</FieldLabel>
            <Input
              id={id}
              autoFocus
              placeholder="https://…"
              value={url}
              aria-invalid={error ? true : undefined}
              onChange={(event) => setUrl(event.target.value)}
            />
            <FieldDescription>
              {error ?? 'Une pull request, un rendu, un fichier partagé.'}
            </FieldDescription>
          </Field>
          <Button type="submit" size="sm" className="justify-self-end">
            Cocher avec cette preuve
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}

/** The request awaiting decisions: who asked, who is left, and the way to the review. */
function PendingBanner({
  project,
  gate,
  viewer,
  onCancel,
}: {
  project: Project
  gate: Gate
  viewer: Viewer
  onCancel: () => void
}) {
  const deciding = canDecideOn(viewer, project, gate)
  const withdraw = canWithdraw(viewer, project, gate)
  // Those who decide: the designated approvers, its requester aside.
  const ids = decidingApprovers({
    approverIds: gateApproverIds(project, gate),
    requestedBy: gate.requestedBy,
  })
  const answered = gate.validations.length
  const waiting =
    gate.kind === 'launch'
      ? 'En attente de la direction.'
      : ids.length === 0
        ? 'En attente du chef de projet.'
        : `${answered} valideur${answered > 1 ? 's' : ''} sur ${ids.length} a répondu.`
  const { from, to } = gateTitle(project, gate)
  return (
    <div className="flex flex-wrap items-center gap-3 border-t bg-warning/8 px-[18px] py-3">
      <Hourglass aria-hidden className="size-4 flex-none text-warning" />
      <span className="min-w-0 flex-1 text-sm">
        {gate.requestedBy === viewer.userId
          ? 'Vous avez demandé'
          : `${personName(project, gate.requestedBy, viewer.userId)} a demandé`}{' '}
        {to
          ? `le passage en ${to}`
          : from === 'Lancement du projet'
            ? 'le lancement'
            : 'la recette'}
        .{' '}
        <span className="text-muted-foreground">
          {deciding ? 'En attente de votre décision.' : waiting}
        </span>
      </span>
      {withdraw && !deciding ? (
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Retirer la demande
        </Button>
      ) : null}
      {/* A link (it opens a page), drawn as a button; once the request has its id. */}
      {gate.id.startsWith('pending-') ? (
        <span className={buttonVariants({ size: 'sm', variant: 'outline' })} aria-disabled>
          Envoi…
        </span>
      ) : (
        <Link
          to="/projets/$projectId/validations/$gateId"
          params={{ projectId: project.id, gateId: gate.id }}
          className={buttonVariants({ size: 'sm', variant: deciding ? 'default' : 'outline' })}
        >
          {deciding ? 'Examiner' : 'Voir la demande'}
        </Link>
      )}
    </div>
  )
}

function Refusal({ project, gate }: { project: Project; gate: Gate }) {
  const refusal = gate.validations.find((v) => v.decision === 'reject')
  if (!refusal) return null
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t px-[18px] py-3 text-[13px]">
      <span className="min-w-0 flex-1">
        <span className="font-medium text-destructive">
          Refusé par {refusal.approverName ?? 'un valideur'}
        </span>
        {refusal.comment ? (
          <span className="text-muted-foreground"> : « {refusal.comment} »</span>
        ) : null}
      </span>
      <Link
        to="/projets/$projectId/validations/$gateId"
        params={{ projectId: project.id, gateId: gate.id }}
        className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
      >
        Voir la discussion
      </Link>
    </div>
  )
}

function Reservations({
  project,
  phaseId,
  drive,
  onLift,
}: {
  project: Project
  phaseId: string | null
  drive: boolean
  onLift: (id: string) => void
}) {
  const open = project.reservations.filter((r) => r.phaseId === phaseId && !r.liftedAt)
  if (open.length === 0) return null
  return (
    <div className="border-t px-[18px] py-3">
      <div className="mb-2 text-[11px] font-semibold tracking-[0.06em] text-subtle uppercase">
        Réserves à lever
      </div>
      <ul className="grid gap-1.5">
        {open.map((reservation) => (
          <li key={reservation.id} className="flex items-center gap-3 text-sm">
            <span className="size-1.5 flex-none rounded-full bg-warning" />
            <span className="flex-1">{reservation.label}</span>
            {drive ? (
              <Button variant="ghost" size="sm" onClick={() => onLift(reservation.id)}>
                Levée
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Asks for a validation, with a word for the approvers (optional). */
/** Who is told of a request: its deciders by name, or the project manager. */
function requestNote(deciders: string[]) {
  return deciders.length > 0
    ? 'Les valideurs sont prévenus par e-mail et décident depuis Ariane.'
    : 'Le chef de projet est prévenu par e-mail et décide depuis Ariane.'
}

function RequestButton({
  label,
  title,
  description = 'Les valideurs sont prévenus par e-mail et décident depuis Ariane.',
  disabled,
  onRequest,
}: {
  label: string
  title: string
  description?: string
  disabled?: boolean
  onRequest: (message: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState('')
  const id = useId()
  return (
    <>
      <Button disabled={disabled} onClick={() => setOpen(true)}>
        {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              onRequest(message)
              setOpen(false)
              setMessage('')
            }}
          >
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>{description}</DialogDescription>
            </DialogHeader>
            <Field>
              <FieldLabel htmlFor={id}>
                Message <span className="font-normal text-muted-foreground">· facultatif</span>
              </FieldLabel>
              <Textarea
                id={id}
                rows={4}
                maxLength={2000}
                placeholder="Où en est-on, ce qui reste à surveiller…"
                value={message}
                onChange={(event) => setMessage(event.target.value)}
              />
            </Field>
            <DialogFooter>
              <DialogClose render={<Button type="button" variant="outline" />}>Annuler</DialogClose>
              <Button type="submit">Envoyer la demande</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

/**
 * "Valider la phase" when no one else decides: one step, with an optional
 * comment and reservations (one per line), traced as a self-validation.
 */
function ValidateButton({
  label,
  title,
  disabled,
  onValidate,
}: {
  label: string
  title: string
  disabled?: boolean
  onValidate: (body: { comment: string; reservations: string[] }, onDone?: () => void) => void
}) {
  const [open, setOpen] = useState(false)
  const [comment, setComment] = useState('')
  const [reservations, setReservations] = useState('')
  const commentId = useId()
  const reservationsId = useId()
  const list = reservations
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  return (
    <>
      <Button disabled={disabled} onClick={() => setOpen(true)}>
        {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              onValidate({ comment, reservations: list })
              setOpen(false)
              setComment('')
              setReservations('')
            }}
          >
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>
                Personne d’autre ne valide : vous validez directement. C’est noté dans le journal.
              </DialogDescription>
            </DialogHeader>
            <Field>
              <FieldLabel htmlFor={commentId}>
                Commentaire <span className="font-normal text-muted-foreground">· facultatif</span>
              </FieldLabel>
              <Textarea
                id={commentId}
                rows={3}
                maxLength={2000}
                placeholder="Où en est-on, ce qui reste à surveiller…"
                value={comment}
                onChange={(event) => setComment(event.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={reservationsId}>
                Réserves <span className="font-normal text-muted-foreground">· facultatif</span>
              </FieldLabel>
              <Textarea
                id={reservationsId}
                rows={3}
                maxLength={2000}
                placeholder="Une par ligne : elles deviennent des tâches de la phase suivante."
                value={reservations}
                onChange={(event) => setReservations(event.target.value)}
              />
            </Field>
            <DialogFooter>
              <DialogClose render={<Button type="button" variant="outline" />}>Annuler</DialogClose>
              <Button type="submit" disabled={list.length > 10}>
                {list.length > 0 ? 'Valider avec réserves' : 'Valider'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** "Clôturer": shows the closing report first, then archives the project. */
function CloseButton({ project, onClose }: { project: Project; onClose: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Clôturer le projet</Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent className="sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>Clôturer « {project.name} » ?</AlertDialogTitle>
            <AlertDialogDescription>
              Le projet est archivé en lecture seule. Voici son bilan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ClosingReport project={project} />
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                onClose()
                setOpen(false)
              }}
            >
              Clôturer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function ClosedCard({ project }: { project: Project }) {
  return (
    <Card
      title="Projet clôturé"
      description={`Archivé en lecture seule${project.closedAt ? ` le ${formatDay(project.closedAt.slice(0, 10), true)}` : ''}.`}
    >
      <div className="border-t px-[18px] py-3">
        <ClosingReport project={project} />
      </div>
    </Card>
  )
}

/** The closing report (cahier des charges, "Clôturé"): planned and actual end of each phase. */
function ClosingReport({ project }: { project: Project }) {
  return (
    <table className="num w-full text-sm">
      <caption className="sr-only">Bilan des délais</caption>
      <thead>
        <tr className="text-left text-xs text-muted-foreground">
          <th className="py-1.5 font-medium">Phase</th>
          <th className="py-1.5 font-medium">Prévue</th>
          <th className="py-1.5 font-medium">Terminée</th>
          <th className="py-1.5 text-right font-medium">Écart</th>
        </tr>
      </thead>
      <tbody>
        {project.phases.map((phase) => {
          const actual = phase.completedAt?.slice(0, 10)
          const gap = actual && phase.endDate ? daysBetween(phase.endDate, actual) : null
          return (
            <tr key={phase.id} className="border-t">
              <td className="py-2">{phase.name}</td>
              <td className="py-2 text-muted-foreground">
                {phase.endDate ? day(phase.endDate) : '—'}
              </td>
              <td className="py-2 text-muted-foreground">{actual ? day(actual) : '—'}</td>
              <td
                className={cn(
                  'py-2 text-right',
                  gap !== null && gap > 0 ? 'text-warning' : 'text-muted-foreground',
                )}
              >
                {gap === null ? '—' : gap === 0 ? 'à l’heure' : gap > 0 ? `+${gap} j` : `${gap} j`}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
