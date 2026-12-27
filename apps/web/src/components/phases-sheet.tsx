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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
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
import { ArrowRight, Check, Ellipsis, GripVertical, Plus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { bareField, PhaseGateEditor } from '#components/phase-gate-editor'
import { UserAvatar } from '#components/user-avatar'
import { api } from '#lib/api'
import { useProjectChange } from '#lib/project-change'
import { schedule } from '#lib/project-templates'
import {
  addDays,
  formatDay,
  formatRange,
  phaseColor,
  type Phase,
  type Project,
} from '#lib/projects'

const NO_OWNER = 'none'

/** Phases are numbered 0, 1, 2… in their order (the API keeps them so). */
const renumber = (phases: Phase[]) => phases.map((phase, position) => ({ ...phase, position }))

/** A phase being created: shown at once, editable once the API has given it an id. */
const isPending = (phase: Phase) => phase.id.startsWith('pending-')

/**
 * "Modifier les phases": the phases on the left, to choose, reorder (drag, or
 * Space then arrows) and add; the chosen one on the right, with its name, dates,
 * owner and gate. Each change shows at once.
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
  // The phase shown: the current one at first. Its place is kept too, for when its
  // id changes (a phase just added gets its own from the API) or it is deleted.
  const [selected, setSelected] = useState(() => {
    const current = phases.findIndex((phase) => phase.status !== 'done')
    const index = Math.max(current, 0)
    return { id: phases[index]?.id, index }
  })
  const found = phases.findIndex((phase) => phase.id === selected.id)
  const index = found >= 0 ? found : Math.max(Math.min(selected.index, phases.length - 1), 0)
  const phase = phases[index]
  // A phase just added is not in the list yet (its place is past the end): wait for it.
  if (phase && (found >= 0 ? index !== selected.index : selected.index < phases.length)) {
    setSelected({ id: phase.id, index })
  }
  // The place of a phase just added: its name is selected, ready to be typed over.
  const [naming, setNaming] = useState<number | null>(null)
  const popup = useRef<HTMLDivElement>(null)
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
    setSelected({ id: pending.id, index: pending.position })
    setNaming(pending.position)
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
  const first = phases[0]?.startDate
  const last = phases.at(-1)?.endDate
  const summary = [
    `${phases.length} phase${phases.length > 1 ? 's' : ''}`,
    first && last ? `${formatDay(first)} → ${formatDay(last)}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        ref={popup}
        // Opening does not light up the first control: nothing was typed yet.
        initialFocus={popup}
        side="right"
        className="gap-0 outline-none data-[side=right]:w-full data-[side=right]:sm:max-w-[920px] md:flex-row"
      >
        <div className="flex max-h-[40%] min-h-0 flex-none flex-col bg-card md:max-h-none md:w-[300px]">
          <SheetHeader className="px-[22px] pt-4 pb-3.5">
            <SheetTitle className="text-[15px] font-semibold">Phases</SheetTitle>
            <SheetDescription className="num text-xs">{summary}</SheetDescription>
          </SheetHeader>
          <div className="min-h-0 overflow-y-auto px-3 pb-3">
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
                <ol className="grid grid-cols-1 gap-0.5">
                  {phases.map((item, position) => (
                    <PhaseItem
                      key={item.id}
                      phase={item}
                      index={position}
                      selected={position === index}
                      onSelect={() => {
                        setSelected({ id: item.id, index: position })
                        setNaming(null)
                      }}
                    />
                  ))}
                </ol>
              </SortableContext>
            </DndContext>
            {phases.length < MAX_PHASES ? (
              <button
                type="button"
                onClick={add}
                className="flex h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm text-muted-foreground hover:text-foreground"
              >
                <Plus aria-hidden className="size-4" />
                Ajouter une phase
              </button>
            ) : null}
          </div>
        </div>

        {phase ? (
          <PhaseDetail
            key={phase.id}
            project={project}
            phase={phase}
            index={index}
            naming={naming === index}
            onNamed={() => setNaming(null)}
            onChange={(fields) => update(phase, fields)}
            onRemove={() => setDeleting(phase)}
          />
        ) : (
          <p className="flex-1 p-6 pt-14 text-muted-foreground">
            Aucune phase. Ajoutez la première pour planifier le projet.
          </p>
        )}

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

function PhaseItem({
  phase,
  index,
  selected,
  onSelect,
}: {
  phase: Phase
  index: number
  selected: boolean
  onSelect: () => void
}) {
  const pending = isPending(phase)
  // Started phases are the project's history: they keep their place and stay (ADR 0004).
  const started = phase.status !== 'upcoming'
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: phase.id, disabled: pending || started })
  const count = phase.criteria.length

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        'group relative flex items-center rounded-[10px] pl-1',
        selected ? 'bg-secondary' : 'hover:bg-foreground/5',
        pending && 'opacity-60',
        // DESIGN.md: a lifted card gets a shadow and grows a little.
        isDragging && 'z-10 scale-[1.02] bg-secondary shadow-lg',
      )}
    >
      {started || pending ? (
        <span aria-hidden className="w-6 flex-none" />
      ) : (
        <button
          ref={setActivatorNodeRef}
          type="button"
          aria-label={`Déplacer ${phase.name}`}
          className={cn(
            'flex h-7 w-6 flex-none cursor-grab items-center justify-center rounded-md text-subtle hover:text-foreground focus-visible:opacity-100 active:cursor-grabbing pointer-coarse:opacity-100',
            !selected && 'opacity-0 group-hover:opacity-100',
          )}
          {...attributes}
          {...listeners}
        >
          <GripVertical aria-hidden className="size-3.5" />
        </button>
      )}
      <button
        type="button"
        aria-current={selected || undefined}
        onClick={onSelect}
        className="flex h-[52px] min-w-0 flex-1 items-center gap-2.5 rounded-[10px] pr-2.5 pl-1.5 text-left"
      >
        <span
          aria-hidden
          className="size-2.5 flex-none rounded-[3px]"
          style={{ background: phaseColor(index) }}
        />
        <span className="min-w-0 flex-1">
          {/* The state shares the name's line: the dates and criteria keep theirs whole. */}
          <span className="flex items-center gap-2">
            <span
              className={cn(
                'min-w-0 flex-1 truncate text-sm font-medium',
                phase.status === 'done' && 'text-muted-foreground',
              )}
            >
              {phase.name}
            </span>
            {phase.status === 'done' ? (
              <Check aria-label="Terminée" className="size-3.5 flex-none text-success" />
            ) : phase.status === 'upcoming' ? null : (
              <span className="flex-none rounded-full bg-info/15 px-2 text-[11px] leading-[18px] font-semibold text-info">
                {phase.status === 'in_review' ? 'En validation' : 'En cours'}
              </span>
            )}
          </span>
          <span className="num block truncate text-xs text-muted-foreground">
            {[
              formatRange(phase.startDate, phase.endDate, '→'),
              count === 0 ? 'sans critère' : `${count} critère${count > 1 ? 's' : ''}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
      </button>
    </li>
  )
}

function PhaseDetail({
  project,
  phase,
  index,
  naming,
  onNamed,
  onChange,
  onRemove,
}: {
  project: Project
  phase: Phase
  index: number
  naming: boolean
  onNamed: () => void
  onChange: (fields: Partial<Pick<Phase, 'name' | 'startDate' | 'endDate' | 'ownerId'>>) => void
  onRemove: () => void
}) {
  const pending = isPending(phase)
  const started = phase.status !== 'upcoming'
  const input = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState(phase.name)
  // Renamed elsewhere (another tab, a rollback): the field follows.
  const [shown, setShown] = useState(phase.name)
  if (shown !== phase.name) {
    setShown(phase.name)
    setDraft(phase.name)
  }
  useEffect(() => {
    if (!naming || pending) return
    input.current?.select()
    onNamed()
  }, [naming, pending, onNamed])

  const owner = project.members.find((member) => member.userId === phase.ownerId)
  const owners = [
    { value: NO_OWNER, label: 'Sans responsable' },
    ...project.members.map((member) => ({ value: member.userId, label: member.name })),
  ]

  function commitName() {
    const name = draft.trim()
    if (!name) setDraft(phase.name)
    else if (name !== phase.name) onChange({ name })
  }

  return (
    <section aria-label={phase.name} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {/* Room on the right for the sheet's close button. */}
      <div className="flex items-center gap-2 py-3 pr-12 pl-6">
        <span
          aria-hidden
          className="size-3 flex-none rounded-[3px]"
          style={{ background: phaseColor(index) }}
        />
        <input
          ref={input}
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
          className={cn(bareField, 'h-9 flex-1 px-1.5 text-xl font-semibold tracking-[-0.02em]')}
        />
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={pending}
                aria-label={`Actions de ${phase.name}`}
                className="text-subtle hover:text-foreground"
              />
            }
          >
            <Ellipsis aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuItem variant="destructive" disabled={started} onClick={onRemove}>
              <Trash2 aria-hidden />
              Supprimer la phase
            </DropdownMenuItem>
            {started ? (
              <p className="px-1.5 py-1 text-xs text-muted-foreground">
                Une phase commencée ne se supprime plus.
              </p>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-1 pb-6">
        <div className="mb-7 flex flex-wrap items-center gap-2">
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
            className="w-auto"
          />
          <ArrowRight aria-hidden className="size-4 flex-none text-subtle max-sm:hidden" />
          <DateField
            label={`Fin de ${phase.name}`}
            hideLabel
            placeholder="Fin"
            value={phase.endDate ?? ''}
            min={phase.startDate ?? undefined}
            onChange={(endDate) => onChange({ endDate: endDate || null })}
            className="w-auto"
          />
          <Select
            items={owners}
            value={phase.ownerId ?? NO_OWNER}
            disabled={pending}
            onValueChange={(value) =>
              onChange({ ownerId: !value || value === NO_OWNER ? null : value })
            }
          >
            <SelectTrigger aria-label={`Responsable de ${phase.name}`} className="max-w-full">
              {owner ? <UserAvatar name={owner.name} image={owner.image} size="sm" /> : null}
              <SelectValue />
            </SelectTrigger>
            {/* Under its button, and wide enough for a name: it does not cover what it changes. */}
            <SelectContent alignItemWithTrigger={false} align="start" className="min-w-52">
              {owners.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {pending ? null : <PhaseGateEditor project={project} phase={phase} />}
      </div>
    </section>
  )
}
