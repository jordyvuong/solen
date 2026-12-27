import { useScrollFade } from '#lib/scroll-fade'
import { rankBetween, TASK_STATUSES, type TaskStatus } from '@repo/core'
import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { cn } from '@repo/ui/lib/utils'
import { Ban, CalendarDays, Flag, ListChecks, MessageSquare, Plus } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { StatusMark } from '#components/status-mark'
import { TaskContextMenu, type TaskMenuActions } from '#components/task-menu'
import { UserAvatar } from '#components/user-avatar'
import type { Project } from '#lib/projects'
import {
  dueLabel,
  isPendingTask,
  labelTint,
  PRIORITY_FLAG,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  type TaskSummary,
} from '#lib/tasks'

/** Done tasks shown before "Voir les N autres": the column of what is left stays in front. */
const DONE_SHOWN = 5

type Columns = Record<TaskStatus, string[]>

const columnId = (status: TaskStatus) => `column:${status}`
const statusOfColumn = (id: UniqueIdentifier) =>
  TASK_STATUSES.find((status) => columnId(status) === id)

function columnsOf(tasks: TaskSummary[]): Columns {
  const columns: Columns = { todo: [], in_progress: [], in_review: [], done: [] }
  for (const task of tasks) columns[task.status].push(task.id)
  return columns
}

/** Where a task lands: its column, and its rank between its new neighbours. */
export interface TaskMove {
  task: TaskSummary
  status: TaskStatus
  rank: number
}

/**
 * The task board: four columns of cards, moved by drag and drop
 * (pointer, or the keyboard with M), a card opened with a click or Space. A new
 * task is typed in a card at the top of its column.
 */
export function TaskBoard({
  project,
  tasks,
  selectedId,
  canEdit,
  creating,
  onCreatingChange,
  onCreate,
  onOpen,
  onMove,
  menu,
}: {
  project: Project
  /** The visible cards (filters applied), in their order. */
  tasks: TaskSummary[]
  selectedId?: string
  canEdit: boolean
  /** The column where a new task is being typed. */
  creating: TaskStatus | null
  onCreatingChange: (status: TaskStatus | null) => void
  onCreate: (status: TaskStatus, title: string) => void
  onOpen: (task: TaskSummary) => void
  onMove: (move: TaskMove) => void
  /** Each card's right-click menu. */
  menu: TaskMenuActions
}) {
  // While dragging, the columns as the pointer reshapes them; else those of the tasks.
  const [dragging, setDragging] = useState<{ id: string; columns: Columns } | null>(null)
  const [showAllDone, setShowAllDone] = useState(false)
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const columns = dragging?.columns ?? columnsOf(tasks)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    // Space and Enter open the card: M picks it up, arrows move it, M or Enter drops it.
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ['KeyM'], cancel: ['Escape'], end: ['KeyM', 'Enter', 'Space'] },
    }),
  )

  const containerOf = (id: UniqueIdentifier, from: Columns) =>
    statusOfColumn(id) ?? TASK_STATUSES.find((status) => from[status].includes(String(id)))

  function onDragStart({ active }: DragStartEvent) {
    setDragging({ id: String(active.id), columns: columnsOf(tasks) })
  }

  // Across columns, the card follows the pointer at once.
  function onDragOver({ active, over }: DragOverEvent) {
    if (!over || !dragging) return
    const from = containerOf(active.id, dragging.columns)
    const to = containerOf(over.id, dragging.columns)
    if (!from || !to || from === to) return
    setDragging((current) => {
      if (!current) return current
      const target = current.columns[to]
      const overIndex = target.indexOf(String(over.id))
      const index = overIndex >= 0 ? overIndex : target.length
      return {
        ...current,
        columns: {
          ...current.columns,
          [from]: current.columns[from].filter((id) => id !== active.id),
          [to]: [...target.slice(0, index), String(active.id), ...target.slice(index)],
        },
      }
    })
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    const current = dragging
    setDragging(null)
    const task = byId.get(String(active.id))
    if (!current || !over || !task) return
    const status = containerOf(active.id, current.columns)
    if (!status) return
    let order = current.columns[status]
    const from = order.indexOf(task.id)
    const overIndex = order.indexOf(String(over.id))
    if (overIndex >= 0 && overIndex !== from) order = arrayMove(order, from, overIndex)
    const index = order.indexOf(task.id)
    const rankOf = (id: string | undefined) => (id ? (byId.get(id)?.rank ?? null) : null)
    const rank = rankBetween(rankOf(order[index - 1]), rankOf(order[index + 1]))
    const before = columnsOf(tasks)[task.status]
    const unchanged = status === task.status && before.indexOf(task.id) === index
    if (!unchanged) onMove({ task, status, rank })
  }

  const draggedTask = dragging ? byId.get(dragging.id) : undefined
  const title = (id: UniqueIdentifier) => byId.get(String(id))?.title ?? ''
  const where = (id: UniqueIdentifier | undefined) => {
    if (id === undefined || !dragging) return ''
    const status = containerOf(id, dragging.columns)
    return status ? TASK_STATUS_LABELS[status] : ''
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDragging(null)}
      accessibility={{
        screenReaderInstructions: {
          draggable:
            'Espace ouvre la tâche. Pour la déplacer, appuyez sur M, utilisez les flèches, puis M ou Entrée pour la poser, Échap pour annuler.',
        },
        announcements: {
          onDragStart: ({ active }) => `Tâche ${title(active.id)} saisie.`,
          onDragOver: ({ active, over }) =>
            over ? `Tâche ${title(active.id)} dans ${where(over.id)}.` : '',
          onDragEnd: ({ active, over }) =>
            `Tâche ${title(active.id)} posée${over ? ` dans ${where(over.id)}` : ''}.`,
          onDragCancel: ({ active }) => `Déplacement de ${title(active.id)} annulé.`,
        },
      }}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3 overflow-auto px-4 pt-4 pb-6 sm:px-6">
        {TASK_STATUSES.map((status) => {
          const ids = columns[status]
          const capped = status === 'done' && !showAllDone && !dragging
          const shown = capped ? ids.slice(0, DONE_SHOWN) : ids
          return (
            <Column
              key={status}
              status={status}
              count={ids.length}
              empty={ids.length === 0 && creating !== status}
              canAdd={canEdit}
              onAdd={() => onCreatingChange(status)}
            >
              {creating === status ? (
                <NewTaskCard
                  onSubmit={(text) => onCreate(status, text)}
                  onClose={() => onCreatingChange(null)}
                />
              ) : null}
              <SortableContext items={shown} strategy={verticalListSortingStrategy}>
                {shown.map((id) => {
                  const task = byId.get(id)
                  return task ? (
                    <SortableCard
                      key={id}
                      task={task}
                      project={project}
                      selected={task.id === selectedId}
                      draggable={canEdit && !isPendingTask(task)}
                      onOpen={() => onOpen(task)}
                      menu={menu}
                    />
                  ) : null
                })}
              </SortableContext>
              {capped && ids.length > DONE_SHOWN ? (
                <button
                  type="button"
                  onClick={() => setShowAllDone(true)}
                  className="self-start rounded-md px-1 text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  Voir{' '}
                  {ids.length - DONE_SHOWN === 1
                    ? 'l’autre'
                    : `les ${ids.length - DONE_SHOWN} autres`}
                </button>
              ) : null}
            </Column>
          )
        })}
      </div>
      <DragOverlay dropAnimation={null}>
        {draggedTask ? <CardBody task={draggedTask} project={project} lifted /> : null}
      </DragOverlay>
    </DndContext>
  )
}

function Column({
  status,
  count,
  empty,
  canAdd,
  onAdd,
  children,
}: {
  status: TaskStatus
  count: number
  empty: boolean
  canAdd: boolean
  onAdd: () => void
  children: React.ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({ id: columnId(status) })
  const fade = useScrollFade<HTMLDivElement>()
  // One stable callback: a new one each render would let go of the element and take it again.
  const both = useCallback(
    (node: HTMLDivElement | null) => {
      setNodeRef(node)
      fade(node)
    },
    [setNodeRef, fade],
  )
  const label = TASK_STATUS_LABELS[status]
  return (
    <section
      aria-label={label}
      data-status={status}
      className="flex max-h-full min-w-[264px] flex-[1_1_0] flex-col rounded-2xl border bg-background/70"
    >
      <div className="flex h-12 flex-none items-center gap-2 pr-2 pl-3.5 text-[13px] font-semibold">
        <StatusMark status={status} />
        <h2>{label}</h2>
        <span className="num rounded-full bg-secondary px-1.5 text-[11px] leading-[18px] font-medium text-muted-foreground">
          {count}
        </span>
        {canAdd ? (
          <button
            type="button"
            aria-label={`Ajouter dans ${label}`}
            onClick={onAdd}
            className="ml-auto flex rounded-md p-1.5 text-muted-foreground outline-none hover:bg-foreground/6 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <Plus aria-hidden className="size-[15px]" />
          </button>
        ) : null}
      </div>
      {/* The whole column receives a card, even empty. */}
      <div
        ref={both}
        className="scrollbar-none scroll-fade-y flex min-h-0 flex-col gap-2 overflow-y-auto px-2 pb-2"
      >
        {children}
        {empty ? (
          <div
            className={cn(
              'flex h-24 items-center justify-center rounded-xl border border-dashed text-[13px] text-subtle',
              isOver && 'border-input bg-foreground/3 text-muted-foreground',
            )}
          >
            {canAdd ? 'Déposez une tâche ici' : 'Aucune tâche'}
          </div>
        ) : null}
        {canAdd ? (
          <button
            type="button"
            onClick={onAdd}
            className="flex h-9 flex-none items-center justify-center gap-2 rounded-lg text-[13px] text-muted-foreground outline-none hover:bg-foreground/5 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <Plus aria-hidden className="size-3.5" />
            Ajouter une tâche
          </button>
        ) : null}
      </div>
    </section>
  )
}

function SortableCard({
  task,
  project,
  selected,
  draggable,
  onOpen,
  menu,
}: {
  task: TaskSummary
  project: Project
  selected: boolean
  draggable: boolean
  onOpen: () => void
  menu: TaskMenuActions
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    disabled: !draggable,
  })
  const pending = isPendingTask(task)
  return (
    <TaskContextMenu task={task} project={project} actions={menu}>
      <button
        ref={setNodeRef}
        type="button"
        {...attributes}
        {...listeners}
        // Space opens the card (the keyboard sensor picks it up with M).
        onClick={() => !pending && onOpen()}
        aria-current={selected ? 'true' : undefined}
        aria-disabled={pending || undefined}
        aria-roledescription={draggable ? 'tâche déplaçable' : undefined}
        aria-label={`${task.key ? `${task.key}, ` : ''}${task.title}`}
        data-task={task.key}
        style={{ transform: CSS.Translate.toString(transform), transition }}
        className={cn(
          'group/card relative block w-full flex-none rounded-xl text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
          isDragging && 'opacity-30',
          pending && 'cursor-default opacity-70',
        )}
      >
        <CardBody task={task} project={project} selected={selected} />
      </button>
    </TaskContextMenu>
  )
}

/**
 * A card's face: number, priority and state; title and the start of its
 * description; labels; then due date, comments, sub-tasks and assignee.
 */
function CardBody({
  task,
  project,
  selected,
  lifted,
}: {
  task: TaskSummary
  project: Project
  selected?: boolean
  lifted?: boolean
}) {
  const assignee = project.members.find((member) => member.userId === task.assigneeId)
  const due = task.dueDate ? dueLabel(task.dueDate, task.status) : null
  const flag = PRIORITY_FLAG[task.priority]
  const done = task.status === 'done'
  return (
    <span
      className={cn(
        // Its menu open (right click): outlined, as a hovered card.
        'flex flex-col gap-2.5 rounded-xl border bg-card p-3.5 transition-colors group-hover/card:border-input group-data-popup-open/card:border-input',
        selected && 'border-foreground/20 bg-secondary',
        lifted && 'rotate-[1.5deg] border-input shadow-xl',
      )}
    >
      <span className="flex min-h-6 items-center gap-2">
        <span className="num text-xs text-subtle">{task.key || '…'}</span>
        {flag ? (
          <span className={cn('inline-flex items-center', flag)}>
            <Flag aria-hidden className="size-3.5" fill="currentColor" fillOpacity={0.25} />
            <span className="sr-only">
              Priorité {TASK_PRIORITY_LABELS[task.priority].toLowerCase()}
            </span>
          </span>
        ) : null}
        {task.blocked ? (
          <span className="inline-flex items-center gap-1 rounded-md bg-warning/12 px-1.5 text-[11px] leading-5 font-medium text-warning-soft">
            <Ban aria-hidden className="size-3" />
            Bloquée
          </span>
        ) : null}
        {assignee ? (
          <UserAvatar name={assignee.name} image={assignee.image} size="sm" className="ml-auto" />
        ) : null}
      </span>
      <span className="flex flex-col gap-1">
        <span
          className={cn(
            'line-clamp-3 text-sm leading-[1.35] font-medium',
            done && 'text-muted-foreground line-through decoration-subtle',
          )}
        >
          {task.title}
        </span>
        {task.description ? (
          <span className="line-clamp-2 text-[13px] leading-[1.45] text-muted-foreground">
            {task.description}
          </span>
        ) : null}
      </span>
      {task.labels.length > 0 ? (
        <span className="flex flex-wrap gap-1.5">
          {task.labels.map((label) => (
            <span
              key={label}
              className={cn(
                'inline-flex h-5 items-center rounded-md px-[7px] text-[11px] font-medium',
                labelTint(label),
              )}
            >
              {label}
            </span>
          ))}
        </span>
      ) : null}
      {due || task.comments > 0 || task.checklist.total > 0 ? (
        <span className="flex items-center gap-3 text-xs text-muted-foreground">
          {task.comments > 0 ? (
            <span className="num inline-flex items-center gap-1.5">
              <MessageSquare aria-hidden className="size-3.5" />
              <span className="sr-only">Commentaires :</span>
              {task.comments}
            </span>
          ) : null}
          {task.checklist.total > 0 ? (
            <span
              className={cn(
                'num inline-flex items-center gap-1.5',
                task.checklist.done === task.checklist.total && 'text-success-soft',
              )}
            >
              <ListChecks aria-hidden className="size-3.5" />
              <span className="sr-only">Sous-tâches :</span>
              {task.checklist.done}/{task.checklist.total}
            </span>
          ) : null}
          {due ? (
            <span
              className={cn(
                'num ml-auto inline-flex items-center gap-1.5',
                due.late && 'text-destructive-soft',
                due.soon && !done && 'text-foreground-2',
              )}
            >
              <CalendarDays aria-hidden className="size-3.5" />
              {due.late ? <span className="sr-only">En retard :</span> : null}
              {due.text}
            </span>
          ) : null}
        </span>
      ) : null}
    </span>
  )
}

/**
 * The card a new task is typed in: Enter creates it and makes room for the next
 * one, clicking away creates it and closes the card, Esc drops it.
 */
export function NewTaskCard({
  onSubmit,
  onClose,
}: {
  onSubmit: (title: string) => void
  onClose: () => void
}) {
  const [title, setTitle] = useState('')
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => ref.current?.focus(), [])

  function create() {
    const text = title.trim()
    if (!text) return
    onSubmit(text)
    setTitle('')
  }

  function onBlur() {
    // Switching window or tab blurs too: the card waits for the user to come back.
    if (document.activeElement === ref.current) return
    create()
    onClose()
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    } else if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      create()
    }
  }

  return (
    <div
      // A click on the card's own padding is not a click away.
      onMouseDown={(event) => event.target !== ref.current && event.preventDefault()}
      className="flex flex-none flex-col gap-2 rounded-xl border border-input bg-card p-3.5"
    >
      <textarea
        ref={ref}
        value={title}
        onChange={(event) => setTitle(event.target.value.replace(/\n/g, ''))}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
        rows={2}
        maxLength={200}
        aria-label="Titre de la nouvelle tâche"
        placeholder="Titre de la tâche"
        className="w-full resize-none bg-transparent text-sm leading-[1.35] font-medium pointer-coarse:text-base outline-none placeholder:text-subtle"
      />
      <p className="text-xs text-muted-foreground">Entrée pour créer · Échap pour annuler</p>
    </div>
  )
}
