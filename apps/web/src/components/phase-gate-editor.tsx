import { canBeApprover, CRITERION_LABEL_MAX, isPhaseLocked, MAX_CRITERIA } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import { Check, Plus, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { UserAvatar } from '#components/user-avatar'
import { api } from '#lib/api'
import { useProjectChange } from '#lib/project-change'
import { PROJECT_ROLE_LABELS, type Criterion, type Phase, type Project } from '#lib/projects'

const mapPhase = (project: Project, phaseId: string, change: (phase: Phase) => Phase) => ({
  ...project,
  phases: project.phases.map((phase) => (phase.id === phaseId ? change(phase) : phase)),
})

/**
 * A text of the phases panel, edited where it is read: no box until it is
 * hovered, then only its border while it is typed in.
 */
export const bareField =
  'min-w-0 rounded-md border border-transparent bg-transparent outline-none pointer-coarse:text-base enabled:hover:bg-foreground/5 focus-visible:border-ring'

/**
 * The gate of a phase (ADR 0004): its exit criteria and who validates it, in the
 * phases panel. Frozen once the phase is in review or done.
 */
export function PhaseGateEditor({ project, phase }: { project: Project; phase: Phase }) {
  const change = useProjectChange(project.id)
  const base = `/projects/${project.id}/phases/${phase.id}`
  const locked = isPhaseLocked(phase.status)
  const [label, setLabel] = useState('')
  const eligible = project.members.filter((member) => canBeApprover(member.role))
  const approvers = project.members.filter((member) => phase.approverIds.includes(member.userId))

  function add() {
    const text = label.trim()
    if (!text) return
    const pending: Criterion = {
      id: `pending-${crypto.randomUUID()}`,
      position: phase.criteria.length,
      label: text,
      status: 'unchecked',
      evidenceUrl: null,
      evidenceTitle: null,
      evidenceFile: null,
      waivedReason: null,
      resolvedBy: null,
      resolvedAt: null,
    }
    change.mutate({
      apply: (p) => mapPhase(p, phase.id, (ph) => ({ ...ph, criteria: [...ph.criteria, pending] })),
      request: () => api(`${base}/criteria`, { method: 'POST', body: { label: text } }),
    })
    setLabel('')
  }

  function rename(criterion: Criterion, text: string) {
    change.mutate({
      apply: (p) =>
        mapPhase(p, phase.id, (ph) => ({
          ...ph,
          criteria: ph.criteria.map((c) => (c.id === criterion.id ? { ...c, label: text } : c)),
        })),
      request: () =>
        api(`${base}/criteria/${criterion.id}`, { method: 'PATCH', body: { label: text } }),
    })
  }

  function remove(criterion: Criterion) {
    change.mutate({
      apply: (p) =>
        mapPhase(p, phase.id, (ph) => ({
          ...ph,
          criteria: ph.criteria.filter((c) => c.id !== criterion.id),
        })),
      request: () => api(`${base}/criteria/${criterion.id}`, { method: 'DELETE' }),
    })
  }

  function toggleApprover(userId: string, on: boolean) {
    const userIds = on
      ? [...phase.approverIds, userId]
      : phase.approverIds.filter((id) => id !== userId)
    change.mutate({
      apply: (p) => mapPhase(p, phase.id, (ph) => ({ ...ph, approverIds: userIds })),
      request: () => api(`${base}/approvers`, { method: 'PUT', body: { userIds } }),
    })
  }

  return (
    <div className="grid gap-7">
      <section aria-label="Critères de sortie">
        <SectionTitle
          aside={
            phase.criteria.length > 0
              ? `${phase.criteria.length} critère${phase.criteria.length > 1 ? 's' : ''}`
              : undefined
          }
        >
          Pour sortir de la phase
        </SectionTitle>
        {phase.criteria.length === 0 ? (
          <p className="py-1.5 text-muted-foreground">
            Aucun critère : la validation ne peut pas être demandée.
          </p>
        ) : null}
        <ul>
          {phase.criteria.map((criterion, index) => (
            <CriterionLine
              key={criterion.id}
              criterion={criterion}
              index={index}
              disabled={locked || criterion.id.startsWith('pending-')}
              removable={!locked}
              onRename={(text) => rename(criterion, text)}
              onRemove={() => remove(criterion)}
            />
          ))}
        </ul>
        {!locked && phase.criteria.length < MAX_CRITERIA ? (
          <form
            className="flex items-center gap-1.5"
            onSubmit={(event) => {
              event.preventDefault()
              add()
            }}
          >
            <Plus aria-hidden className="size-4 flex-none text-subtle" />
            <input
              aria-label={`Nouveau critère de ${phase.name}`}
              maxLength={CRITERION_LABEL_MAX}
              placeholder="Ajouter un critère, puis Entrée"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              // Typed and left without Enter: kept all the same.
              onBlur={add}
              className={`${bareField} h-8 flex-1 px-1.5 placeholder:text-subtle`}
            />
          </form>
        ) : null}
      </section>

      <section aria-label="Valideurs">
        <SectionTitle>Qui valide</SectionTitle>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {approvers.map((member) => (
            <span
              key={member.userId}
              className="flex h-8 items-center gap-1.5 rounded-full bg-secondary pr-3 pl-1 text-[13px]"
            >
              <UserAvatar name={member.name} image={member.image} size="sm" />
              {member.name}
            </span>
          ))}
          {approvers.length === 0 ? (
            <span className="mr-1 text-muted-foreground">
              {eligible.length === 0
                ? 'Personne n’est valideur sur ce projet : le chef de projet validera seul.'
                : 'Le chef de projet valide seul.'}
            </span>
          ) : null}
          {locked || eligible.length === 0 ? null : (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Valideurs de ${phase.name}`}
                    className="text-muted-foreground"
                  />
                }
              >
                <Plus aria-hidden />
                Valideur
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-64">
                {eligible.map((member) => (
                  <DropdownMenuCheckboxItem
                    key={member.userId}
                    checked={phase.approverIds.includes(member.userId)}
                    onCheckedChange={(on) => toggleApprover(member.userId, on)}
                    className="py-1.5"
                  >
                    <UserAvatar name={member.name} image={member.image} size="sm" />
                    <span className="min-w-0 flex-1 truncate">{member.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {PROJECT_ROLE_LABELS[member.role]}
                    </span>
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </section>

      {locked ? (
        <p className="text-xs text-muted-foreground">
          Phase {phase.status === 'done' ? 'terminée' : 'en validation'} : ses critères et ses
          valideurs ne changent plus.
        </p>
      ) : null}
    </div>
  )
}

function SectionTitle({ children, aside }: { children: ReactNode; aside?: string }) {
  return (
    <div className="mb-1.5 flex items-baseline justify-between gap-3">
      <h3 className="text-[11px] font-semibold tracking-[0.06em] text-subtle uppercase">
        {children}
      </h3>
      {aside ? <span className="num text-xs text-subtle">{aside}</span> : null}
    </div>
  )
}

function CriterionLine({
  criterion,
  index,
  disabled,
  removable,
  onRename,
  onRemove,
}: {
  criterion: Criterion
  index: number
  disabled: boolean
  removable: boolean
  onRename: (label: string) => void
  onRemove: () => void
}) {
  const [draft, setDraft] = useState(criterion.label)
  const [shown, setShown] = useState(criterion.label)
  if (shown !== criterion.label) {
    setShown(criterion.label)
    setDraft(criterion.label)
  }
  return (
    <li className="flex items-start gap-1.5">
      {criterion.status === 'unchecked' ? (
        <span
          aria-hidden
          className="mt-2 size-4 flex-none rounded-[5px] border-[1.5px] border-dashed border-subtle"
        />
      ) : (
        <Check aria-label="Rempli ou levé" className="mt-2 size-4 flex-none text-success" />
      )}
      {/* A textarea: a long criterion wraps instead of being cut. */}
      <textarea
        aria-label={`Critère ${index + 1}`}
        value={draft}
        rows={1}
        maxLength={CRITERION_LABEL_MAX}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          const text = draft.trim()
          if (!text) setDraft(criterion.label)
          else if (text !== criterion.label) onRename(text)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            event.currentTarget.blur()
          }
        }}
        className={`${bareField} field-sizing-content min-h-8 flex-1 resize-none px-1.5 py-[5px] leading-5 text-foreground-2`}
      />
      {removable ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Supprimer le critère ${criterion.label}`}
          disabled={disabled}
          onClick={onRemove}
          className="mt-0.5 text-subtle hover:text-foreground"
        >
          <X aria-hidden />
        </Button>
      ) : null}
    </li>
  )
}
