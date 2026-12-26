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
import { CRITERION_LABEL_MAX, MAX_CRITERIA, MAX_PHASES, PHASE_NAME_MAX } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import { Input } from '@repo/ui/components/input'
import { Popover, PopoverContent, PopoverTrigger } from '@repo/ui/components/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@repo/ui/components/select'
import { cn } from '@repo/ui/lib/utils'
import { GripVertical, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { weeksLabel } from '#lib/project-templates'
import { formatRange, phaseColor } from '#lib/projects'

export interface DraftPhase {
  key: string
  name: string
  weeks: number
  /** Exit criteria: a phase closes on proof (ADR 0004). */
  criteria: string[]
  /** Chosen on the people screen; unset, the team's approvers. */
  approverIds?: string[]
}

const WEEK_OPTIONS = Array.from({ length: 12 }, (_, index) => ({
  value: index + 1,
  label: weeksLabel(index + 1),
}))

/**
 * Phases of the creation screen: drag (or Space then arrows) to reorder, type to
 * rename, pick a duration. Dates follow from the project start.
 */
export function PhaseListEditor({
  phases,
  dates,
  onChange,
  focusKey,
}: {
  phases: DraftPhase[]
  /** Computed from the project start; absent without a start date. */
  dates?: { startDate: string; endDate: string }[]
  onChange: (phases: DraftPhase[]) => void
  /** The phase just added: its name field takes the focus. */
  focusKey?: string
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return
    const from = phases.findIndex((phase) => phase.key === active.id)
    const to = phases.findIndex((phase) => phase.key === over.id)
    onChange(arrayMove(phases, from, to))
  }

  function update(key: string, change: Partial<DraftPhase>) {
    onChange(phases.map((phase) => (phase.key === key ? { ...phase, ...change } : phase)))
  }

  return (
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
          items={phases.map((phase) => phase.key)}
          strategy={verticalListSortingStrategy}
        >
          <ol>
            {phases.map((phase, index) => (
              <PhaseRow
                key={phase.key}
                phase={phase}
                index={index}
                range={dates?.[index]}
                autoFocus={phase.key === focusKey}
                onChange={(change) => update(phase.key, change)}
                onRemove={() => onChange(phases.filter((p) => p.key !== phase.key))}
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      {phases.length < MAX_PHASES ? (
        <button
          type="button"
          onClick={() =>
            onChange([
              ...phases,
              { key: crypto.randomUUID(), name: 'Nouvelle phase', weeks: 1, criteria: [] },
            ])
          }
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
  )

  function name(id: string | number) {
    return phases.find((phase) => phase.key === id)?.name ?? ''
  }
}

function PhaseRow({
  phase,
  index,
  range,
  autoFocus,
  onChange,
  onRemove,
}: {
  phase: DraftPhase
  index: number
  range?: { startDate: string; endDate: string }
  autoFocus: boolean
  onChange: (change: Partial<DraftPhase>) => void
  onRemove: () => void
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: phase.key })
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (autoFocus) input.current?.select()
  }, [autoFocus])

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        'relative flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2 py-2 sm:flex-nowrap sm:py-0',
        index > 0 && 'border-t',
        // DESIGN.md: a lifted card gets a shadow and grows a little.
        isDragging && 'z-10 scale-[1.02] border-transparent bg-secondary shadow-lg',
      )}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        aria-label={`Déplacer ${phase.name}`}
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
        ref={input}
        value={phase.name}
        maxLength={PHASE_NAME_MAX}
        aria-label={`Nom de la phase ${index + 1}`}
        onChange={(event) => onChange({ name: event.target.value })}
        className="h-8 min-w-0 flex-1 rounded-md bg-transparent px-1.5 text-sm font-medium outline-none pointer-coarse:text-base hover:bg-foreground/5 focus-visible:bg-input/30 focus-visible:ring-[3px] focus-visible:ring-ring/50"
      />
      <span className="num w-[130px] text-xs text-muted-foreground max-sm:order-last max-sm:pl-[52px]">
        {range ? formatRange(range.startDate, range.endDate) : null}
      </span>
      <CriteriaPopover
        phaseName={phase.name}
        criteria={phase.criteria}
        onChange={(criteria) => onChange({ criteria })}
      />
      <Select
        items={WEEK_OPTIONS}
        value={phase.weeks}
        onValueChange={(weeks) => weeks && onChange({ weeks })}
      >
        <SelectTrigger size="sm" aria-label={`Durée de ${phase.name}`} className="num w-[92px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {WEEK_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={`Supprimer ${phase.name}`}
        onClick={onRemove}
        className="text-subtle hover:text-foreground"
      >
        <Trash2 aria-hidden />
      </Button>
    </li>
  )
}

/** "2 critères": the exit criteria of the phase, edited in place. */
function CriteriaPopover({
  phaseName,
  criteria,
  onChange,
}: {
  phaseName: string
  criteria: string[]
  onChange: (criteria: string[]) => void
}) {
  const [label, setLabel] = useState('')
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={`Critères de sortie de ${phaseName} : ${criteria.length}`}
            className={cn('num', criteria.length === 0 && 'text-muted-foreground')}
          />
        }
      >
        {criteria.length} critère{criteria.length > 1 ? 's' : ''}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <div className="text-sm font-medium">Pour sortir de {phaseName}</div>
        <p className="text-xs text-muted-foreground">
          Cochés avec leur preuve, ou levés par un valideur, avant de passer à la suite.
        </p>
        <ul className="grid gap-1">
          {criteria.map((criterion, index) => (
            <li key={`${criterion}-${index}`} className="flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1">{criterion}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Supprimer le critère ${criterion}`}
                onClick={() => onChange(criteria.filter((_, i) => i !== index))}
              >
                <X aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
        {criteria.length < MAX_CRITERIA ? (
          <div className="flex gap-2">
            <Input
              aria-label={`Nouveau critère de ${phaseName}`}
              maxLength={CRITERION_LABEL_MAX}
              placeholder="Maquettes validées"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              onKeyDown={(event) => {
                // Inside the creation form: Enter adds the criterion, not the next step.
                if (event.key === 'Enter') {
                  event.preventDefault()
                  if (label.trim()) {
                    onChange([...criteria, label.trim()])
                    setLabel('')
                  }
                }
              }}
              className="h-8"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!label.trim()}
              onClick={() => {
                onChange([...criteria, label.trim()])
                setLabel('')
              }}
            >
              Ajouter
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
