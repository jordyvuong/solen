import { canBeApprover, CRITERION_LABEL_MAX, isPhaseLocked, MAX_CRITERIA } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import { Checkbox } from '@repo/ui/components/checkbox'
import { Input } from '@repo/ui/components/input'
import { Label } from '@repo/ui/components/label'
import { Plus, X } from 'lucide-react'
import { useId, useState } from 'react'
import { api } from '#lib/api'
import { useProjectChange } from '#lib/project-change'
import { PROJECT_ROLE_LABELS, type Criterion, type Phase, type Project } from '#lib/projects'

const mapPhase = (project: Project, phaseId: string, change: (phase: Phase) => Phase) => ({
  ...project,
  phases: project.phases.map((phase) => (phase.id === phaseId ? change(phase) : phase)),
})

/**
 * The gate of a phase (ADR 0004): its exit criteria and who validates it, in the
 * phases panel. Frozen once the phase is in review or done.
 */
export function PhaseGateEditor({ project, phase }: { project: Project; phase: Phase }) {
  const change = useProjectChange(project.id)
  const base = `/projects/${project.id}/phases/${phase.id}`
  const locked = isPhaseLocked(phase.status)
  const [label, setLabel] = useState('')
  const addId = useId()
  const eligible = project.members.filter((member) => canBeApprover(member.role))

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
    <div className="grid gap-4 rounded-lg bg-foreground/[0.03] p-3">
      {locked ? (
        <p className="text-xs text-muted-foreground">
          Phase {phase.status === 'done' ? 'terminée' : 'en validation'} : ses critères et ses
          valideurs ne changent plus.
        </p>
      ) : null}

      <fieldset className="grid gap-1.5">
        <legend className="mb-1.5 text-xs font-medium text-muted-foreground">
          Critères de sortie
        </legend>
        {phase.criteria.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Aucun critère : la validation ne peut pas être demandée.
          </p>
        ) : null}
        {phase.criteria.map((criterion, index) => (
          <CriterionField
            key={criterion.id}
            criterion={criterion}
            index={index}
            disabled={locked || criterion.id.startsWith('pending-')}
            onRename={(text) => rename(criterion, text)}
            onRemove={() => remove(criterion)}
          />
        ))}
        {!locked && phase.criteria.length < MAX_CRITERIA ? (
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              add()
            }}
          >
            <Input
              id={addId}
              aria-label={`Nouveau critère de ${phase.name}`}
              maxLength={CRITERION_LABEL_MAX}
              placeholder="Maquettes validées par le client"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              className="h-8"
            />
            <Button type="submit" variant="outline" size="sm" disabled={!label.trim()}>
              <Plus aria-hidden />
              Ajouter
            </Button>
          </form>
        ) : null}
      </fieldset>

      <fieldset className="grid gap-1.5">
        <legend className="mb-1.5 text-xs font-medium text-muted-foreground">Valideurs</legend>
        {eligible.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Personne n’est valideur sur ce projet : le chef de projet validera seul.
          </p>
        ) : (
          eligible.map((member) => {
            const id = `${phase.id}-${member.userId}`
            return (
              <div key={member.userId} className="flex items-center gap-2.5">
                <Checkbox
                  id={id}
                  checked={phase.approverIds.includes(member.userId)}
                  disabled={locked}
                  onCheckedChange={(on) => toggleApprover(member.userId, on === true)}
                />
                <Label htmlFor={id} className="font-normal">
                  {member.name}
                  <span className="text-muted-foreground">{PROJECT_ROLE_LABELS[member.role]}</span>
                </Label>
              </div>
            )
          })
        )}
        {eligible.length > 0 && phase.approverIds.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Sans valideur, le chef de projet valide seul.
          </p>
        ) : null}
      </fieldset>
    </div>
  )
}

function CriterionField({
  criterion,
  index,
  disabled,
  onRename,
  onRemove,
}: {
  criterion: Criterion
  index: number
  disabled: boolean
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
    <div className="flex items-center gap-2">
      <Input
        aria-label={`Critère ${index + 1}`}
        value={draft}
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
        className="h-8"
      />
      {!disabled ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Supprimer le critère ${criterion.label}`}
          onClick={onRemove}
          className="text-subtle hover:text-foreground"
        >
          <X aria-hidden />
        </Button>
      ) : null}
    </div>
  )
}
