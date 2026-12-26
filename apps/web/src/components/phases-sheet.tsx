import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { MAX_PHASES, PHASE_NAME_MAX } from '@repo/core'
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
import { DateField } from '@repo/ui/components/date-field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@repo/ui/components/select'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@repo/ui/components/sheet'
import { cn } from '@repo/ui/lib/utils'
import { ArrowRight, ChevronRight, GripVertical, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Expand } from '#components/expand'
import { PhaseGateEditor } from '#components/phase-gate-editor'
import { api } from '#lib/api'
import { useProjectChange } from '#lib/project-change'
import { schedule } from '#lib/project-templates'
import { addDays, phaseColor, type Phase, type Project } from '#lib/projects'

const NO_OWNER = 'none'

/** Phases are numbered 0, 1, 2… in their order (the API keeps them so). */
const renumber = (phases: Phase[]) => phases.map((phase, position) => ({ ...phase, position }))

/** A phase being created: shown at once, editable once the API has given it an id. */
const isPending = (phase: Phase) => phase.id.startsWith('pending-')

/**
 * "Modifier les phases": rename, date, give an owner, reorder (drag, or Space
 * then arrows), add and delete the phases of a project. Each change shows at once.
 */
export function PhasesSheet({
  project,
  open,
  onOpenChange,
}: {
  project: Project
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const change = useProjectChange(project.id)
  const [deleting, setDeleting] = useState<Phase | null>(null)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const phases = project.phases
  const base = `/projects/${project.id}/phases`

  function update(
    phase: Phase,
    fields: Partial<Pick<Phase, 'name' | 'startDate' | 'endDate' | 'ownerId'>>,
  ) {
    change.mutate({
      apply: (current) => ({
        ...current,
        phases: current.phases.map((p) => (p.id === phase.id ? { ...p, ...fields } : p)),
      }),
      request: () => api(`${base}/${phase.id}`, { method: 'PATCH', body: fields }),
    })
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return
    const next = arrayMove(
      phases,
      phases.findIndex((p) => p.id === active.id),
      phases.findIndex((p) => p.id === over.id),
    )
    change.mutate({
      apply: (current) => ({ ...current, phases: renumber(next) }),
      request: () =>
        api(`${base}/order`, { method: 'PUT', body: { ids: next.map((phase) => phase.id) } }),
    })
  }

  function add() {
    // One week after the last phase, or from the project start.
    const after = phases.at(-1)?.endDate
    const start = after ? nextWorkingDay(addDays(after, 1)) : project.startDate
    const range = start ? schedule(start, [1])[0] : undefined
    const body = {
      name: 'Nouvelle phase',
      startDate: range?.startDate ?? null,
      endDate: range?.endDate ?? null,
    }
    const pending: Phase = {
      id: `pending-${crypto.randomUUID()}`,
      position: phases.length,
      ownerId: null,
      status: 'upcoming',
      startedAt: null,
      completedAt: null,
      criteria: [],
      approverIds: [],
      ...body,
    }
    change.mutate({
      apply: (current) => ({ ...current, phases: [...current.phases, pending] }),
      request: () => api(base, { method: 'POST', body }),
    })
  }

  function remove(phase: Phase) {
    change.mutate({
      apply: (current) => ({
        ...current,
        phases: renumber(current.phases.filter((p) => p.id !== phase.id)),
      }),
      request: () => api(`${base}/${phase.id}`, { method: 'DELETE' }),
    })
  }

  const name = (id: string | number) => phases.find((phase) => phase.id === id)?.name ?? ''

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
      >
        <SheetHeader className="border-b">
          <SheetTitle>Modifier les phases</SheetTitle>
          <SheetDescription>
            Glissez pour réordonner. Chaque modification est enregistrée aussitôt.
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <section aria-label="Phases" className="rounded-xl border bg-card p-1.5">
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={onDragEnd}
              accessibility={{
                screenReaderInstructions: {
                  draggable:
                    'Pour déplacer une phase, appuyez sur Espace, utilisez les flèches, puis Espace pour la poser ou Échap pour annuler.',
                },
                announcements: {
                  onDragStart: ({ active }) => `Phase ${name(active.id)} saisie.`,
                  onDragOver: ({ active, over }) =>
                    over ? `Phase ${name(active.id)} au-dessus de ${name(over.id)}.` : '',
                  onDragEnd: ({ active }) => `Phase ${name(active.id)} posée.`,
                  onDragCancel: ({ active }) => `Déplacement de ${name(active.id)} annulé.`,
                },
              }}
            >
              <SortableContext
                items={phases.map((phase) => phase.id)}
                strategy={verticalListSortingStrategy}
              >
                <ol>
                  {phases.map((phase, index) => (
                    <PhaseRow
                      key={phase.id}
                      phase={phase}
                      index={index}
                      project={project}
                      members={project.members}
                      onChange={(fields) => update(phase, fields)}
                      onRemove={() => setDeleting(phase)}
                    />
                  ))}
                </ol>
              </SortableContext>
            </DndContext>
            {phases.length < MAX_PHASES ? (
              <button
                type="button"
                onClick={add}
                className={cn(
                  'flex h-[46px] w-full items-center gap-2.5 rounded-lg px-3.5 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50',
                  phases.length > 0 && 'border-t',
                )}
              >
                <Plus aria-hidden className="size-4" />
                Ajouter une phase
              </button>
            ) : null}
          </section>
        </div>

        <AlertDialog open={deleting !== null} onOpenChange={(next) => !next && setDeleting(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Supprimer « {deleting?.name} » ?</AlertDialogTitle>
              <AlertDialogDescription>
                Ses dates et son responsable seront perdus. La suppression est inscrite au journal
                d’audit.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Annuler</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => {
                  if (deleting) remove(deleting)
                  setDeleting(null)
                }}
              >
                Supprimer
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SheetContent>
    </Sheet>
  )
}

/** A date falling on a weekend moves to the Monday after. */
function nextWorkingDay(iso: string) {
  const weekday = new Date(`${iso}T00:00:00Z`).getUTCDay()
  return weekday === 6 ? addDays(iso, 2) : weekday === 0 ? addDays(iso, 1) : iso
}

function PhaseRow({
  project,
  phase,
  index,
  members,
  onChange,
  onRemove,
}: {
  project: Project
  phase: Phase
  index: number
  members: Project['members']
  onChange: (fields: Partial<Pick<Phase, 'name' | 'startDate' | 'endDate' | 'ownerId'>>) => void
  onRemove: () => void
}) {
  const pending = isPending(phase)
  // Started phases are the project's history: they keep their place and stay (ADR 0004).
  const started = phase.status !== 'upcoming'
  const [gateOpen, setGateOpen] = useState(false)
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: phase.id, disabled: pending || started })
  const [draft, setDraft] = useState(phase.name)
  // Renamed elsewhere (another tab, a rollback): the field follows.
  const [shown, setShown] = useState(phase.name)
  if (shown !== phase.name) {
    setShown(phase.name)
    setDraft(phase.name)
  }
  const owners = [
    { value: NO_OWNER, label: 'Sans responsable' },
    ...members.map((member) => ({ value: member.userId, label: member.name })),
  ]

  function commitName() {
    const name = draft.trim()
    if (!name) setDraft(phase.name)
    else if (name !== phase.name) onChange({ name })
  }

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        'relative flex flex-col gap-2 rounded-lg px-2 py-2.5',
        index > 0 && 'border-t',
        pending && 'opacity-60',
        // DESIGN.md: a lifted card gets a shadow and grows a little.
        isDragging && 'z-10 scale-[1.02] border-transparent bg-secondary shadow-lg',
      )}
    >
      <div className="flex items-center gap-3">
        <button
          ref={setActivatorNodeRef}
          type="button"
          aria-label={`Déplacer ${phase.name}`}
          disabled={pending || started}
          className="flex size-7 flex-none cursor-grab items-center justify-center rounded-md text-subtle outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 active:cursor-grabbing"
          {...attributes}
          {...listeners}
        >
          <GripVertical aria-hidden className="size-4" />
        </button>
        <span
          aria-hidden
          className="size-2.5 flex-none rounded-[3px]"
          style={{ background: phaseColor(index) }}
        />
        <input
          value={draft}
          maxLength={PHASE_NAME_MAX}
          disabled={pending}
          aria-label={`Nom de la phase ${index + 1}`}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commitName}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              event.currentTarget.blur()
            }
          }}
          className="h-8 min-w-0 flex-1 rounded-md bg-transparent px-1.5 text-sm font-medium outline-none pointer-coarse:text-base hover:bg-foreground/5 focus-visible:bg-input/30 focus-visible:ring-[3px] focus-visible:ring-ring/50"
        />
        <Select
          items={owners}
          value={phase.ownerId ?? NO_OWNER}
          disabled={pending}
          onValueChange={(value) =>
            onChange({ ownerId: !value || value === NO_OWNER ? null : value })
          }
        >
          <SelectTrigger
            aria-label={`Responsable de ${phase.name}`}
            className="w-[132px] sm:w-[160px]"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {owners.map((owner) => (
              <SelectItem key={owner.value} value={owner.value}>
                {owner.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Supprimer ${phase.name}`}
          disabled={pending || started}
          title={started ? 'Une phase commencée ne se supprime plus' : undefined}
          onClick={onRemove}
          className="text-subtle hover:text-foreground"
        >
          <Trash2 aria-hidden />
        </Button>
      </div>
      <div className="flex items-start gap-2 pl-[52px]">
        <div className="flex min-w-0 flex-1 items-start gap-2 pr-9">
          <DateField
            label={`Début de ${phase.name}`}
            hideLabel
            placeholder="Début"
            value={phase.startDate ?? ''}
            onChange={(startDate) =>
              // A start after the end moves the end along.
              onChange(
                phase.endDate && startDate > phase.endDate
                  ? { startDate, endDate: startDate }
                  : { startDate: startDate || null },
              )
            }
            className="min-w-0 flex-1"
          />
          <ArrowRight aria-hidden className="mt-2.5 size-4 flex-none text-muted-foreground" />
          <DateField
            label={`Fin de ${phase.name}`}
            hideLabel
            placeholder="Fin"
            value={phase.endDate ?? ''}
            min={phase.startDate ?? undefined}
            onChange={(endDate) => onChange({ endDate: endDate || null })}
            className="min-w-0 flex-1"
          />
        </div>
      </div>
      {pending ? null : (
        <div className="pl-[52px]">
          <button
            type="button"
            aria-expanded={gateOpen}
            onClick={() => setGateOpen(!gateOpen)}
            className="flex items-center gap-1.5 rounded-md py-1 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <ChevronRight
              aria-hidden
              className={cn('size-3.5 transition-transform', gateOpen && 'rotate-90')}
            />
            {phase.criteria.length} critère{phase.criteria.length > 1 ? 's' : ''} ·{' '}
            {phase.approverIds.length === 0
              ? 'sans valideur'
              : `${phase.approverIds.length} valideur${phase.approverIds.length > 1 ? 's' : ''}`}
          </button>
          <Expand>
            {gateOpen ? (
              <div className="pt-2">
                <PhaseGateEditor project={project} phase={phase} />
              </div>
            ) : null}
          </Expand>
        </div>
      )}
    </li>
  )
}
