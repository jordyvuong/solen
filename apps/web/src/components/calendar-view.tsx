import {
  addDays,
  addMonths,
  localDay,
  monthGrid,
  moveToDay,
  weekDays,
  type TaskStatus,
} from '@repo/core'
import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type KeyboardCoordinateGetter,
} from '@dnd-kit/core'
import { Button } from '@repo/ui/components/button'
import { cn } from '@repo/ui/lib/utils'
import { Link } from '@tanstack/react-router'
import { ChevronLeft, ChevronRight, Link2, Plus } from 'lucide-react'
import { Fragment, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { ProjectMark } from '#components/project-mark'
import { Segmented, SegmentedItem } from '#components/segmented'
import { StatusMark } from '#components/status-mark'
import { dueLabel, TASK_STATUS_LABELS } from '#lib/tasks'

export type CalendarPeriod = 'semaine' | 'mois' | 'planning'

const PERIODS: { value: CalendarPeriod; label: string; key: string }[] = [
  { value: 'semaine', label: 'Semaine', key: 's' },
  { value: 'mois', label: 'Mois', key: 'm' },
  { value: 'planning', label: 'Planning', key: 'p' },
]

const format = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat('fr-FR', { ...options, timeZone: 'UTC' })
  return (iso: string) => formatter.format(new Date(`${iso}T12:00:00Z`))
}
const monthTitle = format({ month: 'long', year: 'numeric' })
const fullDay = format({ weekday: 'long', day: 'numeric', month: 'long' })
const shortDay = format({ day: 'numeric', month: 'short' })
const shortDayYear = format({ day: 'numeric', month: 'short', year: 'numeric' })
const clock = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

const WEEKDAYS = ['Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.', 'Dim.']

export interface CalendarTask {
  id: string
  title: string
  status: TaskStatus
  dueDate: string | null
  /** Its project, where several projects share the calendar. */
  project?: { id: string; name: string }
  movable: boolean
  selected?: boolean
}

export interface CalendarMeeting {
  id: string
  projectId: string
  title: string
  startsAt: string
  endsAt: string
  project?: { id: string; name: string }
  movable: boolean
}

/** A phase that ends, or the delivery of a project: shown, never moved. */
export interface CalendarMilestone {
  id: string
  projectId: string
  day: string
  label: string
  color: string | undefined
  project?: { id: string; name: string }
}

interface DayItems {
  meetings: CalendarMeeting[]
  tasks: CalendarTask[]
  milestones: CalendarMilestone[]
}

type Dragged = { task: CalendarTask } | { meeting: CalendarMeeting }

/** One arrow press moves what is held by one day of the grid. */
const byCell: KeyboardCoordinateGetter = (event, { currentCoordinates, context }) => {
  const cell = context.over?.rect
  if (!cell) return
  const step: Record<string, [number, number]> = {
    ArrowLeft: [-cell.width, 0],
    ArrowRight: [cell.width, 0],
    ArrowUp: [0, -cell.height],
    ArrowDown: [0, cell.height],
  }
  const move = step[event.code]
  if (!move) return
  event.preventDefault()
  return { x: currentCoordinates.x + move[0], y: currentCoordinates.y + move[1] }
}

// The day under the pointer; with the keyboard, the closest one.
const overDay: CollisionDetection = (args) =>
  args.pointerCoordinates ? pointerWithin(args) : closestCenter(args)

/**
 * The calendar (Calendrier mockup): tasks on their due date, meetings, phase ends
 * and deliveries. A week, a month or a list of the month; what is movable goes to
 * another day by drag and drop (M with the keyboard). The pages give it what to show.
 */
export function CalendarView({
  heading: Heading = 'h2',
  tasks,
  meetings,
  milestones,
  period,
  anchor,
  shortcuts,
  extra,
  emptyNotice,
  onShow,
  onAdd,
  draft,
  onOpenTask,
  taskMenu,
  onDue,
  onMoveMeeting,
}: {
  /** `h1` where the month is the page's title. */
  heading?: 'h1' | 'h2'
  tasks: CalendarTask[]
  meetings: CalendarMeeting[]
  milestones: CalendarMilestone[]
  period: CalendarPeriod
  /** A day of the week or month shown; today by default. */
  anchor?: string
  /** The period's keys, off while something else has them. */
  shortcuts: boolean
  /** What the page adds to the bar: a count, filters. */
  extra?: ReactNode
  /** Said above the grid when the week or month shown holds nothing. */
  emptyNotice?: ReactNode
  onShow: (next: { period?: CalendarPeriod; anchor?: string }) => void
  /** The "+" of a day; without it, nothing is created here. */
  onAdd?: (day: string) => void
  /** A task being typed in a day: `on` it, or today if it is in sight. */
  draft?: { on: string | null; render: (day: string) => ReactNode }
  onOpenTask: (id: string) => void
  /** Wraps a task's chip in its menu. */
  taskMenu?: (id: string, chip: ReactElement) => ReactElement
  onDue: (taskId: string, dueDate: string) => void
  onMoveMeeting: (meeting: CalendarMeeting, startsAt: string, endsAt: string) => void
}) {
  const today = localDay(new Date())
  const day = anchor ?? today
  const [dragged, setDragged] = useState<Dragged | null>(null)

  const week = weekDays(day)
  const month = monthGrid(day)
  const inMonth = (iso: string) => iso.slice(0, 7) === day.slice(0, 7)
  const inPeriod = period === 'semaine' ? (iso: string) => week.includes(iso) : inMonth
  const newDay = draft
    ? (draft.on ??
      (inPeriod(today) ? today : period === 'semaine' ? week[0]! : `${day.slice(0, 7)}-01`))
    : null

  const items = new Map<string, DayItems>()
  const at = (iso: string) => {
    let entry = items.get(iso)
    if (!entry) items.set(iso, (entry = { meetings: [], tasks: [], milestones: [] }))
    return entry
  }
  for (const milestone of milestones) at(milestone.day).milestones.push(milestone)
  for (const meeting of [...meetings].sort((a, b) => a.startsAt.localeCompare(b.startsAt))) {
    at(localDay(new Date(meeting.startsAt))).meetings.push(meeting)
  }
  for (const task of tasks) if (task.dueDate) at(task.dueDate).tasks.push(task)
  const empty = ![...items.keys()].some(inPeriod)

  const shift = (direction: 1 | -1) =>
    onShow({
      anchor: period === 'semaine' ? addDays(day, 7 * direction) : addMonths(day, direction),
    })

  // ← and → change the week or the month, A comes back to today, S, M and P the view.
  const latest = useRef<(event: KeyboardEvent) => void>(() => {})
  useEffect(() => {
    latest.current = (event) => {
      if (!shortcuts || dragged || event.defaultPrevented) return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (
        target?.closest(
          'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]',
        )
      ) {
        return
      }
      const key = event.key.toLowerCase()
      const view = PERIODS.find((option) => option.key === key)
      if (view) onShow({ period: view.value })
      else if (key === 'arrowleft') shift(-1)
      else if (key === 'arrowright') shift(1)
      else if (key === 'a') onShow({ anchor: today })
      else return
      event.preventDefault()
    }
  })
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => latest.current(event)
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: byCell,
      keyboardCodes: { start: ['KeyM'], cancel: ['Escape'], end: ['KeyM', 'Enter', 'Space'] },
    }),
  )

  function onDragEnd({ over }: DragEndEvent) {
    const held = dragged
    setDragged(null)
    const target = over ? String(over.id) : null
    if (!held || !target) return
    if ('task' in held) {
      if (held.task.dueDate !== target) onDue(held.task.id, target)
      return
    }
    const { meeting } = held
    if (localDay(new Date(meeting.startsAt)) === target) return
    const moved = moveToDay(new Date(meeting.startsAt), new Date(meeting.endsAt), target)
    onMoveMeeting(meeting, moved.startsAt.toISOString(), moved.endsAt.toISOString())
  }

  const title =
    period === 'semaine'
      ? `${shortDay(week[0]!)} – ${shortDayYear(week[6]!)}`
      : capitalize(monthTitle(day))
  const unit = period === 'semaine' ? 'Semaine' : 'Mois'

  const dayContent = (iso: string, draggable: boolean) => {
    const entry = items.get(iso)
    return (
      <>
        {entry?.meetings.map((meeting) => (
          <MeetingChip
            key={meeting.id}
            meeting={meeting}
            draggable={draggable && meeting.movable}
          />
        ))}
        {entry?.tasks.map((task) => {
          const element = (
            <TaskChip
              task={task}
              today={today}
              draggable={draggable && task.movable}
              onOpen={() => onOpenTask(task.id)}
            />
          )
          return <Fragment key={task.id}>{taskMenu?.(task.id, element) ?? element}</Fragment>
        })}
        {entry?.milestones.map((milestone) => (
          <Link
            key={milestone.id}
            to="/projets/$projectId"
            params={{ projectId: milestone.projectId }}
            title={milestone.label}
            className={cn(chip, 'font-medium')}
          >
            <span
              aria-hidden
              className="size-2 flex-none rotate-45"
              style={{ background: milestone.color }}
            />
            <ChipMark project={milestone.project} />
            <span className="truncate">{milestone.label}</span>
          </Link>
        ))}
        {newDay === iso ? draft?.render(iso) : null}
      </>
    )
  }

  const listed = [...new Set([...items.keys(), ...(newDay ? [newDay] : [])])].filter(inMonth).sort()

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:px-6">
        <Heading className="min-w-36 text-base font-semibold">{title}</Heading>
        <div className="flex gap-0.5">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`${unit} ${period === 'semaine' ? 'précédente' : 'précédent'}`}
            aria-keyshortcuts="ArrowLeft"
            onClick={() => shift(-1)}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`${unit} ${period === 'semaine' ? 'suivante' : 'suivant'}`}
            aria-keyshortcuts="ArrowRight"
            onClick={() => shift(1)}
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
        <Button
          variant="ghost"
          size="sm"
          aria-keyshortcuts="A"
          onClick={() => onShow({ anchor: today })}
        >
          Aujourd’hui
        </Button>
        {extra}
        <Segmented label="Période" className="ml-auto">
          {PERIODS.map((option) => (
            <SegmentedItem
              key={option.value}
              chosen={period === option.value}
              onClick={() => onShow({ period: option.value })}
            >
              {option.label}
            </SegmentedItem>
          ))}
        </Segmented>
        {/* Greyed, no tag: the tooltip says why (a disabled button takes no pointer). */}
        <span title="Ajouter à Google ou Outlook · bientôt">
          <Button variant="ghost" size="sm" disabled>
            <Link2 aria-hidden />
            <span className="max-2xl:sr-only">Ajouter à Google ou Outlook</span>
            <span className="sr-only"> (bientôt)</span>
          </Button>
        </span>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={overDay}
        onDragStart={({ active }) => setDragged(active.data.current as Dragged)}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragged(null)}
        accessibility={{
          screenReaderInstructions: {
            draggable:
              'Espace ouvre. Pour changer de jour, appuyez sur M, utilisez les flèches, puis M ou Entrée pour poser, Échap pour annuler.',
          },
          announcements: {
            onDragStart: ({ active }) => `${nameOf(active.data.current as Dragged)} saisie.`,
            onDragOver: ({ over }) => (over ? capitalize(fullDay(String(over.id))) : ''),
            onDragEnd: ({ over }) => (over ? `Posée le ${fullDay(String(over.id))}.` : ''),
            onDragCancel: () => 'Déplacement annulé.',
          },
        }}
      >
        <div className="min-h-0 flex-1 overflow-auto">
          {empty && emptyNotice ? (
            <div className="px-4 pb-2 text-sm text-muted-foreground sm:px-6">{emptyNotice}</div>
          ) : null}
          {period === 'planning' ? (
            <div className="px-4 py-2 sm:px-6">
              {listed.length === 0 && !emptyNotice ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Rien ce mois-ci : ni tâche à échéance, ni réunion, ni fin d’étape.
                </p>
              ) : (
                listed.map((iso) => (
                  <section
                    key={iso}
                    aria-label={fullDay(iso)}
                    className="flex flex-col gap-2 py-2.5 sm:flex-row sm:gap-6"
                  >
                    <h3
                      className={cn(
                        'w-48 flex-none text-[13px] text-muted-foreground',
                        iso === today && 'font-semibold text-foreground',
                      )}
                    >
                      {capitalize(fullDay(iso))}
                      {iso === today ? ' · aujourd’hui' : ''}
                    </h3>
                    <div className="flex min-w-0 max-w-xl flex-1 flex-col gap-1">
                      {dayContent(iso, false)}
                    </div>
                  </section>
                ))
              )}
            </div>
          ) : (
            <div
              className={cn(
                'grid min-w-[720px] grid-cols-7',
                period === 'semaine' && 'min-h-full grid-rows-[auto_1fr]',
              )}
            >
              {WEEKDAYS.map((name, index) => (
                <div
                  key={name}
                  className="border-b border-border/60 px-2.5 py-1.5 text-[11px] font-semibold tracking-wider text-subtle uppercase"
                >
                  {period === 'semaine' ? `${name} ${Number(week[index]!.slice(8))}` : name}
                </div>
              ))}
              {(period === 'semaine' ? week : month).map((iso) => (
                <Day
                  key={iso}
                  iso={iso}
                  today={iso === today}
                  outside={period === 'mois' && !inMonth(iso)}
                  // The week's head already gives the dates.
                  number={
                    period === 'semaine'
                      ? null
                      : iso.endsWith('-01')
                        ? shortDay(iso)
                        : String(Number(iso.slice(8)))
                  }
                  onAdd={onAdd}
                >
                  {dayContent(iso, true)}
                </Day>
              ))}
            </div>
          )}
        </div>
        <DragOverlay dropAnimation={null}>
          {dragged ? (
            <div className={cn(chip, 'border bg-popover shadow-lg')}>
              <span className="truncate">{nameOf(dragged)}</span>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  )
}

const nameOf = (held: Dragged) => ('task' in held ? held.task.title : held.meeting.title)

const chip =
  'flex min-h-6 w-full items-center gap-1.5 rounded-md px-1.5 text-left text-xs outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50'

function Day({
  iso,
  today,
  outside,
  number,
  onAdd,
  children,
}: {
  iso: string
  today: boolean
  outside: boolean
  number: string | null
  onAdd?: (iso: string) => void
  children: ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({ id: iso })
  return (
    <div
      ref={setNodeRef}
      role="group"
      aria-label={fullDay(iso)}
      aria-current={today ? 'date' : undefined}
      className={cn(
        'group/day flex min-w-0 flex-col gap-0.5 border-r border-b border-border/50 p-1.5 nth-[7n]:border-r-0',
        number !== null && 'min-h-32',
        outside && 'bg-background/50',
        isOver && 'bg-info/10',
      )}
    >
      <div className="flex h-6 items-center justify-between">
        <span
          aria-hidden
          className={cn(
            'num px-1 text-xs text-muted-foreground',
            outside && 'text-subtle',
            today &&
              number !== null &&
              'flex h-5.5 min-w-5.5 items-center justify-center rounded-full bg-destructive font-semibold text-white',
          )}
        >
          {number}
        </span>
        {onAdd ? (
          <button
            type="button"
            aria-label={`Nouvelle tâche le ${fullDay(iso)}`}
            onClick={() => onAdd(iso)}
            className="flex size-5 items-center justify-center rounded-md text-muted-foreground outline-none pointer-fine:opacity-0 group-hover/day:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <Plus aria-hidden className="size-3.5" />
          </button>
        ) : null}
      </div>
      {children}
    </div>
  )
}

/** The project's initial; no arcs, too small to count in a chip. */
function ChipMark({ project }: { project?: { id: string; name: string } }) {
  return project ? (
    <ProjectMark projectId={project.id} name={project.name} ring={false} className="size-3.5" />
  ) : null
}

function TaskChip({
  task,
  today,
  draggable,
  onOpen,
}: {
  task: CalendarTask
  today: string
  draggable: boolean
  onOpen: () => void
}) {
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({
    id: task.id,
    data: { task } satisfies Dragged,
    disabled: !draggable,
  })
  const late = task.dueDate ? dueLabel(task.dueDate, task.status, today).late : false
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...(draggable ? { ...attributes, ...listeners } : {})}
      onClick={onOpen}
      title={task.title}
      aria-label={`${task.title}, ${TASK_STATUS_LABELS[task.status]}${late ? ', en retard' : ''}`}
      className={cn(
        chip,
        'text-foreground-2',
        late && 'text-destructive',
        task.status === 'done' && 'text-muted-foreground',
        task.selected && 'bg-accent',
        isDragging && 'opacity-40',
      )}
    >
      <StatusMark status={task.status} />
      <ChipMark project={task.project} />
      <span className={cn('truncate', task.status === 'done' && 'line-through')}>{task.title}</span>
    </button>
  )
}

function MeetingChip({ meeting, draggable }: { meeting: CalendarMeeting; draggable: boolean }) {
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({
    id: meeting.id,
    data: { meeting } satisfies Dragged,
    disabled: !draggable,
  })
  return (
    <Link
      ref={setNodeRef}
      to="/projets/$projectId/comptes-rendus"
      params={{ projectId: meeting.projectId }}
      search={{ reunion: meeting.id }}
      // The link's own drag of the browser would take the pointer from dnd-kit.
      draggable={false}
      {...(draggable ? { ...attributes, role: undefined, ...listeners } : {})}
      title={meeting.title}
      className={cn(chip, 'bg-violet-500/16 text-violet-200', isDragging && 'opacity-40')}
    >
      <span className="num flex-none opacity-75">{clock.format(new Date(meeting.startsAt))}</span>
      <ChipMark project={meeting.project} />
      <span className="truncate">{meeting.title}</span>
    </Link>
  )
}

/** A title typed in the day: Entrée adds it and stays for the next, Échap closes. */
export function CalendarDraft({
  day,
  onSubmit,
  onClose,
}: {
  day: string
  onSubmit: (title: string) => void
  onClose: () => void
}) {
  const [title, setTitle] = useState('')
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (!title.trim()) return onClose()
        onSubmit(title.trim())
        setTitle('')
      }}
    >
      <input
        autoFocus
        value={title}
        maxLength={200}
        aria-label={`Titre de la tâche du ${fullDay(day)}`}
        placeholder="Titre, puis Entrée"
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          onClose()
        }}
        onBlur={() => {
          if (title.trim()) onSubmit(title.trim())
          onClose()
        }}
        className="h-7 w-full min-w-0 rounded-md border bg-card px-1.5 text-xs outline-none focus:border-input pointer-coarse:text-base"
      />
    </form>
  )
}
