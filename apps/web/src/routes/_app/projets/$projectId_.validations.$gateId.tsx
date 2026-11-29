import type { Decision } from '@repo/core'
import { Badge } from '@repo/ui/components/badge'
import { Button } from '@repo/ui/components/button'
import { Field, FieldLabel } from '@repo/ui/components/field'
import { Input } from '@repo/ui/components/input'
import { Popover, PopoverContent, PopoverTrigger } from '@repo/ui/components/popover'
import { Textarea } from '@repo/ui/components/textarea'
import { cn } from '@repo/ui/lib/utils'
import { useIsMutating, useQuery } from '@tanstack/react-query'
import { createFileRoute, Link, notFound } from '@tanstack/react-router'
import { ArrowLeft, ArrowRight, Check, Link2, Minus, Plus, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { SoonTag } from '#components/app-shell/soon'
import { UserAvatar } from '#components/user-avatar'
import { ApiError } from '#lib/api'
import { useGateActions } from '#lib/gate-actions'
import { projectChangeKey } from '#lib/project-change'
import {
  approveLabel,
  canDecideOn,
  DECISION_LABELS,
  GATE_STATUS_LABELS,
  gateApproverIds,
  gateTitle,
  personName,
  type Viewer,
} from '#lib/gates'
import {
  formatDay,
  PROJECT_ROLE_LABELS,
  projectQuery,
  type Criterion,
  type Gate,
  type Phase,
  type Project,
} from '#lib/projects'

export const Route = createFileRoute('/_app/projets/$projectId_/validations/$gateId')({
  staticData: { title: 'Projets' },
  loader: async ({ context, params }) => {
    try {
      const project = await context.queryClient.ensureQueryData(projectQuery(params.projectId))
      if (!project.gates.some((gate) => gate.id === params.gateId)) throw notFound()
      return { crumb: project.name }
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) throw notFound()
      throw error
    }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: `Validation · ${loaderData?.crumb ?? 'Projet'} · Ariane` }],
  }),
  component: ValidationPage,
})

const timeFormat = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })

/** "aujourd'hui à 11:42", "le 6 janv. à 9:05". */
function when(iso: string) {
  const date = new Date(iso)
  const today = new Date().toDateString() === date.toDateString()
  return `${today ? 'aujourd’hui' : `le ${formatDay(iso.slice(0, 10))}`} à ${timeFormat.format(date)}`
}

/** "il y a 5 min", "il y a 2 h", "le 6 janv.". */
function ago(iso: string) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
  if (minutes < 1) return 'à l’instant'
  if (minutes < 60) return `il y a ${minutes} min`
  if (minutes < 24 * 60) return `il y a ${Math.round(minutes / 60)} h`
  return `le ${formatDay(iso.slice(0, 10))}`
}

/**
 * Review of a gate (Validation mockup): the request, the exit criteria with their
 * proof, the decisions taken, and the viewer's own decision (V to validate, R to
 * refuse). A decided gate shows here as a record.
 */
function ValidationPage() {
  const { projectId, gateId } = Route.useParams()
  const { me } = Route.useRouteContext()
  const { data: project } = useQuery(projectQuery(projectId))
  const gate = project?.gates.find((g) => g.id === gateId)
  if (!project || !gate) return null

  const viewer: Viewer = { userId: me.user.id, orgRole: me.role ?? 'member' }
  const deciding = canDecideOn(viewer, project, gate)
  const phase = gate.phaseId ? project.phases.find((p) => p.id === gate.phaseId) : undefined
  const ids = gateApproverIds(project, gate)
  const { from, to } = gateTitle(project, gate)
  const answered = gate.validations.length

  return (
    <div className="mx-auto flex max-w-[1120px] flex-col gap-6 px-4 pt-7 pb-12 sm:px-8">
      <div className="flex flex-col gap-2.5">
        <Link
          to="/projets/$projectId"
          params={{ projectId: project.id }}
          className="inline-flex w-fit items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft aria-hidden className="size-3.5" />
          {project.name}
        </Link>
        <div className="flex flex-wrap items-center gap-3.5">
          <h1 className="flex items-center gap-3 text-2xl font-semibold tracking-[-0.02em]">
            {from}
            {to ? (
              <>
                <ArrowRight aria-label="vers" className="size-5 text-muted-foreground" />
                {to}
              </>
            ) : null}
          </h1>
          <StatusBadge gate={gate} deciding={deciding} />
        </div>
        <p className="text-sm text-muted-foreground">
          Demandé par{' '}
          {gate.requestedBy === viewer.userId
            ? 'vous'
            : personName(project, gate.requestedBy, viewer.userId)}{' '}
          {when(gate.createdAt)}
          {gate.kind === 'launch'
            ? ''
            : ids.length > 0
              ? ` · ${answered} valideur${answered > 1 ? 's' : ''} sur ${ids.length} a répondu`
              : ' · sans valideur, le chef de projet décide'}
        </p>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-5">
          {phase ? (
            <CriteriaReview
              project={project}
              phase={phase}
              gate={gate}
              viewer={viewer}
              deciding={deciding}
            />
          ) : (
            <ProjectSummary project={project} gate={gate} />
          )}

          <Discussion project={project} gate={gate} viewer={viewer} />
        </div>

        <Decisions
          project={project}
          gate={gate}
          phase={phase}
          viewer={viewer}
          deciding={deciding}
          approverIds={ids}
        />
      </div>
    </div>
  )
}

function StatusBadge({ gate, deciding }: { gate: Gate; deciding: boolean }) {
  const tone =
    gate.status === 'pending'
      ? 'bg-warning/14 text-warning-soft'
      : gate.status === 'rejected'
        ? 'bg-destructive/14 text-destructive'
        : gate.status === 'cancelled'
          ? ''
          : 'bg-success/14 text-success-soft'
  return (
    <Badge variant="secondary" className={tone}>
      {gate.status === 'pending' && deciding
        ? 'En attente de votre décision'
        : GATE_STATUS_LABELS[gate.status]}
    </Badge>
  )
}

/** The exit criteria, as the approver examines them; an unchecked one can be waived here. */
function CriteriaReview({
  project,
  phase,
  gate,
  viewer,
  deciding,
}: {
  project: Project
  phase: Phase
  gate: Gate
  viewer: Viewer
  deciding: boolean
}) {
  const actions = useGateActions(project, viewer.userId)
  const done = phase.criteria.filter((c) => c.status !== 'unchecked').length
  const complete = done === phase.criteria.length
  return (
    <section aria-labelledby="criteria" className="overflow-hidden rounded-xl border bg-card">
      <div className="flex items-center justify-between px-[18px] pt-4 pb-3">
        <h2 id="criteria" className="text-base font-semibold">
          Critères de sortie
        </h2>
        <span
          className={cn(
            'num text-[13px] font-semibold',
            complete ? 'text-success-soft' : 'text-warning-soft',
          )}
        >
          {done} sur {phase.criteria.length} remplis
        </span>
      </div>
      <ul>
        {phase.criteria.map((criterion) => (
          <li
            key={criterion.id}
            className="flex flex-wrap items-center gap-x-3.5 gap-y-2 border-t px-[18px] py-3.5"
          >
            <CriterionMark criterion={criterion} />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{criterion.label}</div>
              <div className="text-xs text-muted-foreground">
                {criterion.status === 'unchecked'
                  ? 'Pas encore rempli'
                  : `${criterion.status === 'waived' ? 'Levé par ' : ''}${personName(project, criterion.resolvedBy, viewer.userId)} · ${criterion.resolvedAt ? formatDay(criterion.resolvedAt.slice(0, 10)) : ''}${criterion.waivedReason ? ` · ${criterion.waivedReason}` : ''}`}
              </div>
            </div>
            {criterion.evidenceUrl ? (
              <a
                href={criterion.evidenceUrl}
                target="_blank"
                rel="noreferrer"
                className="flex max-w-[240px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs text-foreground-2 hover:border-input"
              >
                <Link2 aria-hidden className="size-3.5 flex-none" />
                <span className="truncate">{new URL(criterion.evidenceUrl).host}</span>
              </a>
            ) : null}
            {deciding && gate.status === 'pending' && criterion.status === 'unchecked' ? (
              <WaivePopover
                label={criterion.label}
                onWaive={(reason) => actions.waive(phase, criterion, reason)}
              />
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  )
}

function CriterionMark({ criterion }: { criterion: Criterion }) {
  if (criterion.status === 'checked') {
    return (
      <span className="flex size-[18px] flex-none items-center justify-center rounded-full bg-success text-background">
        <Check aria-hidden className="size-3" strokeWidth={3} />
        <span className="sr-only">Coché :</span>
      </span>
    )
  }
  if (criterion.status === 'waived') {
    return (
      <span className="flex size-[18px] flex-none items-center justify-center rounded-full bg-secondary text-muted-foreground">
        <Minus aria-hidden className="size-3" strokeWidth={3} />
        <span className="sr-only">Levé :</span>
      </span>
    )
  }
  return (
    <span className="size-[18px] flex-none rounded-full border-[1.5px] border-dashed border-warning">
      <span className="sr-only">Pas rempli :</span>
    </span>
  )
}

/** "Lever ce critère": the approver waives it, with a reason (journalised). */
function WaivePopover({ label, onWaive }: { label: string; onWaive: (reason: string) => void }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const id = useId()
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="outline" size="sm" aria-label={`Lever le critère ${label}`} />}
      >
        Lever
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <form
          className="grid gap-2.5"
          onSubmit={(event) => {
            event.preventDefault()
            if (!reason.trim()) return
            onWaive(reason.trim())
            setOpen(false)
          }}
        >
          <Field>
            <FieldLabel htmlFor={id}>Pourquoi le lever ?</FieldLabel>
            <Input
              id={id}
              autoFocus
              required
              maxLength={2000}
              placeholder="Validé en réunion, sans objet…"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          <Button type="submit" size="sm" disabled={!reason.trim()} className="justify-self-end">
            Lever le critère
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}

/** For a launch or an acceptance: what is being approved. */
function ProjectSummary({ project, gate }: { project: Project; gate: Gate }) {
  const managers = project.members.filter((m) => m.role === 'project_manager')
  const open = project.reservations.filter((r) => !r.liftedAt)
  return (
    <section aria-labelledby="summary" className="overflow-hidden rounded-xl border bg-card">
      <div className="px-[18px] pt-4 pb-3">
        <h2 id="summary" className="text-base font-semibold">
          {gate.kind === 'launch' ? 'Ce que vous approuvez' : 'Le projet à recetter'}
        </h2>
        <p className="mt-1 text-[13px] text-muted-foreground">
          {gate.kind === 'launch'
            ? 'La fiche, les phases et l’équipe du projet. Le cahier des charges s’y ajoutera.'
            : 'Les phases terminées et les réserves qui restent à lever.'}
        </p>
      </div>
      <dl className="grid grid-cols-[140px_minmax(0,1fr)] gap-y-2 border-t px-[18px] py-3 text-sm">
        <dt className="text-muted-foreground">Chef de projet</dt>
        <dd>{managers.map((m) => m.name).join(', ') || '—'}</dd>
        <dt className="text-muted-foreground">Client</dt>
        <dd>{project.client ?? '—'}</dd>
        <dt className="text-muted-foreground">Équipe</dt>
        <dd>
          {project.members.length} personne{project.members.length > 1 ? 's' : ''}
        </dd>
        <dt className="text-muted-foreground">Phases</dt>
        <dd>{project.phases.map((p) => p.name).join(' · ') || '—'}</dd>
        {gate.kind === 'acceptance' ? (
          <>
            <dt className="text-muted-foreground">Réserves ouvertes</dt>
            <dd>{open.length === 0 ? 'Aucune' : open.map((r) => r.label).join(' · ')}</dd>
          </>
        ) : null}
      </dl>
    </section>
  )
}

type Entry =
  | { kind: 'request'; gate: Gate; at: string }
  | { kind: 'decision'; gate: Gate; validation: Gate['validations'][number]; at: string }
  | { kind: 'cancelled'; gate: Gate; at: string }

/**
 * The whole thread of this phase (or of the launch, or of the acceptance), in
 * order: every request with its message, every decision with its comment and
 * reservations, withdrawals. A refusal then a new request keeps what was said.
 */
function thread(project: Project, gate: Gate): Entry[] {
  const same = project.gates.filter((g) => g.kind === gate.kind && g.phaseId === gate.phaseId)
  const entries: Entry[] = same.flatMap((g) => [
    { kind: 'request' as const, gate: g, at: g.createdAt },
    ...g.validations.map((validation) => ({
      kind: 'decision' as const,
      gate: g,
      validation,
      at: validation.createdAt,
    })),
    ...(g.status === 'cancelled' && g.decidedAt
      ? [{ kind: 'cancelled' as const, gate: g, at: g.decidedAt }]
      : []),
  ])
  return entries.sort((a, b) => a.at.localeCompare(b.at))
}

/** Validation mockup "Discussion": what was asked and decided, across the requests. */
function Discussion({ project, gate, viewer }: { project: Project; gate: Gate; viewer: Viewer }) {
  const entries = thread(project, gate)
  const requests = entries.filter((e) => e.kind === 'request').length
  return (
    <section aria-labelledby="discussion" className="flex flex-col gap-3.5">
      <h2 id="discussion" className="text-base font-semibold">
        Discussion
      </h2>
      <ol className="flex flex-col gap-4">
        {entries.map((entry) => {
          const current = entry.gate.id === gate.id
          const who =
            entry.kind === 'decision' ? entry.validation.approverId : entry.gate.requestedBy
          const name = who === viewer.userId ? 'Vous' : personName(project, who, viewer.userId)
          const action =
            entry.kind === 'request'
              ? requests > 1
                ? `a demandé la validation${current ? ' (demande en cours)' : ''}`
                : 'a demandé la validation'
              : entry.kind === 'cancelled'
                ? 'a retiré la demande'
                : DECISION_LABELS[entry.validation.decision].toLowerCase()
          const text =
            entry.kind === 'request'
              ? entry.gate.message
              : entry.kind === 'decision'
                ? entry.validation.comment
                : null
          return (
            <li
              key={`${entry.kind}-${entry.gate.id}-${entry.at}`}
              className={cn('flex gap-3', !current && 'opacity-80')}
            >
              <UserAvatar
                name={personName(project, who, '')}
                image={project.members.find((m) => m.userId === who)?.image}
              />
              <div className="min-w-0">
                <div className="text-[13px]">
                  <span className="font-semibold">{name}</span>
                  <span
                    className={cn(
                      'text-muted-foreground',
                      entry.kind === 'decision' &&
                        entry.validation.decision === 'reject' &&
                        'text-destructive',
                    )}
                  >
                    {' '}
                    · {action}
                  </span>
                  <span className="text-muted-foreground"> · {ago(entry.at)}</span>
                </div>
                {text ? (
                  <p className="mt-1 text-sm whitespace-pre-line text-foreground-2">{text}</p>
                ) : null}
                {entry.kind === 'decision' && entry.validation.reservations.length > 0 ? (
                  <ul className="mt-1.5 grid gap-1 text-sm text-foreground-2">
                    {entry.validation.reservations.map((r) => (
                      <li key={r} className="flex items-center gap-2">
                        <span className="size-1.5 flex-none rounded-full bg-warning" />
                        {r}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </li>
          )
        })}
      </ol>
      <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
        Commenter sans décider
        <SoonTag className="ml-0" />
      </div>
    </section>
  )
}

/** "Votre décision" (Validation mockup), or the decisions taken once it is decided. */
function Decisions({
  project,
  gate,
  phase,
  viewer,
  deciding,
  approverIds,
}: {
  project: Project
  gate: Gate
  phase: Phase | undefined
  viewer: Viewer
  deciding: boolean
  approverIds: string[]
}) {
  const actions = useGateActions(project, viewer.userId)
  // A criterion being lifted or checked is not saved yet: deciding waits for it,
  // or the server would find the phase still blocked.
  const saving = useIsMutating({ mutationKey: projectChangeKey(project.id) }) > 0
  const [comment, setComment] = useState('')
  const [withReservations, setWithReservations] = useState(false)
  const [reservations, setReservations] = useState<string[]>([''])
  const [error, setError] = useState<string>()
  const commentRef = useRef<HTMLTextAreaElement>(null)
  const commentId = useId()

  const blocked = phase ? phase.criteria.filter((c) => c.status === 'unchecked').length : 0
  const anyOne = gate.kind === 'launch' || approverIds.length === 0
  const people = anyOne
    ? gate.validations.map((v) => v.approverId ?? '').filter(Boolean)
    : approverIds

  function decide(decision: Decision) {
    const kept = reservations.map((r) => r.trim()).filter(Boolean)
    if (decision === 'reject' && !comment.trim()) {
      setError('Expliquez votre refus dans le commentaire.')
      commentRef.current?.focus()
      return
    }
    if (decision === 'approve_with_reservations' && kept.length === 0) {
      setError('Indiquez au moins une réserve.')
      return
    }
    setError(undefined)
    actions.decide(gate, {
      decision,
      comment,
      reservations: decision === 'approve_with_reservations' ? kept : [],
    })
  }

  // V validates, R refuses (Validation mockup), outside a field.
  useEffect(() => {
    if (!deciding) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, [contenteditable="true"], [role="dialog"]')) return
      const key = event.key.toLowerCase()
      if (key === 'v' && blocked === 0 && !saving) {
        event.preventDefault()
        decide(withReservations ? 'approve_with_reservations' : 'approve')
      } else if (key === 'r') {
        event.preventDefault()
        decide('reject')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  return (
    <aside
      aria-labelledby="decision"
      className="flex flex-col gap-[18px] rounded-xl border bg-card p-5 lg:sticky lg:top-5"
    >
      <h2 id="decision" className="text-base font-semibold">
        {deciding ? 'Votre décision' : 'Décisions'}
      </h2>

      <div className="flex flex-col gap-3">
        {people.map((id) => {
          const v = gate.validations.find((x) => x.approverId === id)
          return (
            <div key={id} className="flex items-center gap-3">
              <UserAvatar
                name={personName(project, id, '')}
                image={project.members.find((m) => m.userId === id)?.image}
              />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">
                  {personName(project, id, viewer.userId)}
                </div>
                <div className="text-xs text-muted-foreground">
                  {v ? ago(v.createdAt) : roleOf(project, id)}
                </div>
              </div>
              <Badge
                variant="secondary"
                className={
                  !v
                    ? ''
                    : v.decision === 'reject'
                      ? 'bg-destructive/14 text-destructive'
                      : 'bg-success/14 text-success-soft'
                }
              >
                {v ? DECISION_LABELS[v.decision] : 'En attente'}
              </Badge>
            </div>
          )
        })}
        <p className="text-xs text-muted-foreground">
          {gate.kind === 'launch'
            ? 'Une personne de la direction suffit.'
            : anyOne
              ? 'Sans valideur désigné, le chef de projet décide seul ; c’est tracé.'
              : `${approverIds.length > 1 ? `Les ${approverIds.length} valideurs doivent` : 'Le valideur doit'} approuver ; un refus suffit à refuser.`}
        </p>
      </div>

      {deciding ? (
        <>
          <Field>
            <FieldLabel htmlFor={commentId}>
              Commentaire{' '}
              <span className="font-normal text-muted-foreground">· obligatoire pour refuser</span>
            </FieldLabel>
            <Textarea
              id={commentId}
              ref={commentRef}
              rows={3}
              maxLength={2000}
              placeholder="Ajouter une précision pour l’équipe"
              value={comment}
              onChange={(event) => setComment(event.target.value)}
            />
          </Field>

          {withReservations ? (
            <fieldset className="grid gap-2">
              <legend className="mb-2 text-sm font-medium">Réserves à lever</legend>
              {reservations.map((value, index) => (
                <div key={index} className="flex gap-2">
                  <Input
                    aria-label={`Réserve ${index + 1}`}
                    maxLength={200}
                    placeholder="Ce qui reste à corriger"
                    value={value}
                    onChange={(event) =>
                      setReservations(
                        reservations.map((r, i) => (i === index ? event.target.value : r)),
                      )
                    }
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Retirer la réserve ${index + 1}`}
                    onClick={() =>
                      setReservations(
                        reservations.length > 1 ? reservations.filter((_, i) => i !== index) : [''],
                      )
                    }
                  >
                    <X aria-hidden />
                  </Button>
                </div>
              ))}
              {reservations.length < 10 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="justify-self-start"
                  onClick={() => setReservations([...reservations, ''])}
                >
                  <Plus aria-hidden />
                  Ajouter une réserve
                </Button>
              ) : null}
            </fieldset>
          ) : null}

          {error ? (
            <p role="alert" className="text-[13px] text-destructive">
              {error}
            </p>
          ) : null}
          {blocked > 0 ? (
            <p className="text-[13px] text-warning-soft">
              {blocked} critère{blocked > 1 ? 's' : ''} à cocher ou lever avant de valider.
            </p>
          ) : null}

          <div className="flex flex-col gap-2">
            <Button
              size="lg"
              disabled={blocked > 0 || saving}
              onClick={() => decide(withReservations ? 'approve_with_reservations' : 'approve')}
              aria-keyshortcuts="V"
            >
              {withReservations ? 'Valider avec réserves' : approveLabel(project, gate)}
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="text-destructive"
              onClick={() => decide('reject')}
              aria-keyshortcuts="R"
            >
              Refuser
            </Button>
            {gate.kind !== 'launch' ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setWithReservations(!withReservations)}
              >
                {withReservations ? 'Valider sans réserve' : 'Valider avec réserves…'}
              </Button>
            ) : null}
          </div>

          <div className="flex flex-col gap-2.5 border-t pt-4">
            <div className="text-[11px] font-semibold tracking-[0.06em] text-subtle uppercase">
              Ensuite
            </div>
            {next(project, gate, viewer.userId).map((line) => (
              <div key={line} className="flex gap-2.5 text-[13px] text-foreground-2">
                <ArrowRight
                  aria-hidden
                  className="mt-0.5 size-3.5 flex-none text-muted-foreground"
                />
                {line}
              </div>
            ))}
          </div>
        </>
      ) : gate.status === 'pending' ? (
        <p className="text-[13px] text-muted-foreground">
          {gate.validations.some((v) => v.approverId === viewer.userId)
            ? 'Votre décision est enregistrée. La demande attend les autres valideurs.'
            : 'Vous suivez cette demande sans la décider.'}
        </p>
      ) : (
        <p className="text-[13px] text-muted-foreground">
          {GATE_STATUS_LABELS[gate.status]}
          {gate.decidedAt ? ` ${when(gate.decidedAt)}` : ''}.
        </p>
      )}
    </aside>
  )
}

function roleOf(project: Project, userId: string) {
  const role = project.members.find((m) => m.userId === userId)?.role
  return role ? PROJECT_ROLE_LABELS[role] : 'Direction'
}

/** What a validation sets in motion (the "Ensuite" list). */
function next(project: Project, gate: Gate, viewerId: string) {
  const requester = personName(project, gate.requestedBy, '')
  const lines: string[] = []
  if (gate.kind === 'launch') lines.push('Le chef de projet peut démarrer le projet')
  if (gate.kind === 'phase') {
    const index = project.phases.findIndex((p) => p.id === gate.phaseId)
    const following = project.phases[index + 1]
    lines.push(following ? `La phase ${following.name} s’ouvre` : 'Le projet passe en recette')
  }
  if (gate.kind === 'acceptance') lines.push('Le chef de projet peut clôturer le projet')
  // No email to oneself: the API sends it to a requester who did not decide.
  if (gate.requestedBy && gate.requestedBy !== viewerId) lines.push(`${requester} reçoit un e-mail`)
  lines.push('Décision inscrite au journal d’audit')
  return lines
}
