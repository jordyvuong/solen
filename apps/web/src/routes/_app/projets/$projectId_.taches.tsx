import { addDays, canEditTasks, isReadOnly, localDay, type TaskStatus } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import { Kbd } from '@repo/ui/components/kbd'
import { Shortcut } from '#components/shortcut'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@repo/ui/components/sheet'
import { cn } from '@repo/ui/lib/utils'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, notFound, useNavigate } from '@tanstack/react-router'
import { ChevronDown, Plus } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { TopBarAction } from '#components/app-shell/top-bar-slot'
import { TasksDoneIcon } from '#components/icons'
import { TaskBoard, type TaskMove } from '#components/task-board'
import { Segmented, SegmentedItem } from '#components/segmented'
import { TaskCalendar } from '#components/task-calendar'
import { TaskList } from '#components/task-list'
import type { TaskMenuActions } from '#components/task-menu'
import { TaskDetail, TaskWindow } from '#components/task-detail'
import { showUndoToast } from '#components/undo-toast'
import { api, ApiError } from '#lib/api'
import { currentPhase } from '#lib/gates'
import { errorMessage } from '#lib/messages'
import { useMediaQuery } from '#lib/media-query'
import { phaseColor, PROJECTS_KEY, projectQuery } from '#lib/projects'
import {
  isPendingTask,
  copyTaskLink,
  tasksQuery,
  useTaskChange,
  type TaskDetail as Detail,
  type TaskSummary,
} from '#lib/tasks'
import { toast } from 'sonner'

/** The board's state in the URL, so a filtered board or an open task can be shared. */
interface TasksSearch {
  /** The open task, by its number ("RSW-12"). */
  tache?: string
  /** A phase id, "toutes" or "aucune"; by default the phase in progress. */
  etape?: string
  /** A member's id, or "personne". */
  responsable?: string
  etiquette?: string
  moi?: true
  /** The open task in the large window rather than the panel. */
  agrandie?: true
  /** Opens with a new task being typed (Ctrl K, "Nouvelle tâche"). */
  nouvelle?: true
  /** The list or the calendar rather than the board (the default). */
  vue?: 'liste' | 'calendrier'
  /** The calendar's week or list, rather than the month (the default). */
  periode?: 'semaine' | 'planning'
  /** A day of the week or month the calendar shows; today by default. */
  jour?: string
}

const ALL = 'toutes'
const NO_PHASE = 'aucune'
const NOBODY = 'personne'
const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined)
// A real day: "2026-02-30" from a hand-written link is not one.
const isDay = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) &&
  addDays(value, 0) === value

export const Route = createFileRoute('/_app/projets/$projectId_/taches')({
  staticData: { title: 'Projets' },
  validateSearch: (search: Record<string, unknown>): TasksSearch => ({
    tache: text(search.tache),
    etape: text(search.etape),
    responsable: text(search.responsable),
    etiquette: text(search.etiquette),
    ...(search.moi === true || search.moi === 'true' ? { moi: true as const } : {}),
    ...(search.agrandie === true || search.agrandie === 'true' ? { agrandie: true as const } : {}),
    ...(search.vue === 'liste' || search.vue === 'calendrier' ? { vue: search.vue } : {}),
    ...(search.periode === 'semaine' || search.periode === 'planning'
      ? { periode: search.periode }
      : {}),
    ...(typeof search.jour === 'string' && isDay(search.jour) ? { jour: search.jour } : {}),
  }),
  loader: async ({ context, params }) => {
    try {
      const [project] = await Promise.all([
        context.queryClient.ensureQueryData(projectQuery(params.projectId)),
        context.queryClient.ensureQueryData(tasksQuery(params.projectId)),
      ])
      return { crumb: project.name, section: 'Tâches' }
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) throw notFound()
      throw error
    }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: `Tâches · ${loaderData?.crumb ?? 'Projet'} · Ariane` }],
  }),
  notFoundComponent: () => (
    <div className="px-7 py-10 text-sm text-muted-foreground">
      Ce projet n’existe pas ou ne vous est pas visible.{' '}
      <Link to="/" className="text-foreground underline underline-offset-4">
        Retour à l’accueil
      </Link>
    </div>
  ),
  component: TasksPage,
})

/** A field, menu or dialog is using the keys: the page's shortcuts stay quiet. */
function typing(target: EventTarget | null) {
  const element = target as HTMLElement | null
  return Boolean(
    element?.closest(
      'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]',
    ),
  )
}

/** The tasks of a project (Tâches mockup): the board, its filters, and the open task beside it. */
function TasksPage() {
  const { projectId } = Route.useParams()
  const search = Route.useSearch()
  const { me } = Route.useRouteContext()
  const navigate = useNavigate({ from: Route.fullPath })
  const queryClient = useQueryClient()
  const { data: project } = useQuery(projectQuery(projectId))
  const { data: tasks = [] } = useQuery(tasksQuery(projectId))
  const change = useTaskChange(projectId)
  const wide = useMediaQuery('(min-width: 1024px)')
  const [newIn, setNewIn] = useState<TaskStatus | null>(null)
  const [stageMenuOpen, setStageMenuOpen] = useState(false)
  const topRanks = useRef<Partial<Record<TaskStatus, number>>>({})

  const canEdit = project
    ? canEditTasks({ orgRole: me.role ?? 'member', projectRole: project.myRole }) &&
      !isReadOnly(project.status)
    : false
  const canComment = project ? !isReadOnly(project.status) : false
  // "Nouvelle tâche" from Ctrl K opens the board with a new task being typed.
  const creating = newIn ?? (search.nouvelle && canEdit ? 'todo' : null)
  function setCreating(status: TaskStatus | null) {
    setNewIn(status)
    if (search.nouvelle)
      void navigate({ search: (previous) => ({ ...previous, nouvelle: undefined }), replace: true })
  }

  // Shortcuts of the mockups: C (or T) creates, F filters by phase, Space enlarges the
  // open task (a focused button keeps Space), Esc closes it.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return
      if (typing(event.target)) return
      const key = event.key.toLowerCase()
      if ((key === 'c' || key === 't') && canEdit) {
        event.preventDefault()
        setCreating('todo')
      } else if (key === 'f') {
        event.preventDefault()
        setStageMenuOpen(true)
      } else if (event.key === ' ' && search.tache && !search.agrandie) {
        const target = event.target as HTMLElement | null
        if (target?.closest('button, a, [role="button"]')) return
        event.preventDefault()
        setSearch({ agrandie: true })
      } else if (event.key === 'Escape' && search.tache) {
        event.preventDefault()
        close()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  if (!project) return null

  const current = currentPhase(project)
  // By default the phase in progress (mockup: "Étape : Production"), else every task.
  // The calendar spans phases: there, every task.
  const calendar = search.vue === 'calendrier'
  const defaultStage = calendar ? ALL : (current?.id ?? ALL)
  const stage = search.etape ?? defaultStage
  const stagePhase = project.phases.find((phase) => phase.id === stage)
  const labels = [...new Set(tasks.flatMap((task) => task.labels))].sort((a, b) =>
    a.localeCompare(b, 'fr'),
  )
  const visible = tasks.filter(
    (task) =>
      (stage === ALL || (stage === NO_PHASE ? task.phaseId === null : task.phaseId === stage)) &&
      (!search.responsable ||
        (search.responsable === NOBODY
          ? task.assigneeId === null
          : task.assigneeId === search.responsable)) &&
      (!search.etiquette || task.labels.includes(search.etiquette)) &&
      (!search.moi || task.assigneeId === me.user.id),
  )
  const selected = search.tache ? tasks.find((task) => task.key === search.tache) : undefined
  const filtered = Boolean(search.responsable || search.etiquette || search.moi)

  const setSearch = (next: Partial<TasksSearch>, replace = true) =>
    void navigate({ search: (previous) => ({ ...previous, ...next }), replace })
  // Opening the open task again (a click, or Space on its card) enlarges it.
  const open = (task: TaskSummary) =>
    task.key === search.tache
      ? setSearch({ agrandie: true })
      : setSearch({ tache: task.key }, !search.tache)
  function close() {
    setSearch({ tache: undefined, agrandie: undefined })
  }

  function create(status: TaskStatus, title: string, dueDate: string | null = null) {
    // The new task fits the filters, so it stays in sight.
    const phaseId = stage === ALL ? undefined : stage === NO_PHASE ? null : stage
    const assigneeId = search.moi
      ? me.user.id
      : search.responsable && search.responsable !== NOBODY
        ? search.responsable
        : undefined
    const taskLabels = search.etiquette ? [search.etiquette] : undefined
    // At the top of its column, where it was typed.
    // Typed fast, two tasks can leave before the board shows the first: the last rank given counts too.
    const ranks = tasks.filter((task) => task.status === status).map((task) => task.rank)
    const given = topRanks.current[status]
    if (given !== undefined) ranks.push(given)
    const rank = ranks.length > 0 ? Math.min(...ranks) - 1 : 0
    topRanks.current[status] = rank
    const pending: TaskSummary = {
      id: `pending-${Date.now()}`,
      key: '',
      number: 0,
      title,
      description: null,
      status,
      priority: 'none',
      assigneeId: assigneeId ?? null,
      dueDate,
      phaseId: phaseId === undefined ? (current?.id ?? null) : phaseId,
      labels: taskLabels ?? [],
      rank,
      criterionId: null,
      sourceGateId: null,
      completedAt: null,
      createdAt: new Date().toISOString(),
      checklist: { total: 0, done: 0 },
      comments: 0,
      blockedBy: [],
      blocked: false,
    }
    change.mutate({
      board: (list) => [pending, ...list],
      request: () =>
        api(`/projects/${projectId}/tasks`, {
          method: 'POST',
          body: {
            title,
            status,
            rank,
            phaseId,
            assigneeId,
            labels: taskLabels,
            dueDate: dueDate ?? undefined,
          },
        }),
    })
  }

  function move({ task, status, rank }: TaskMove) {
    change.mutate({
      board: (list) =>
        list
          .map((t) =>
            t.id === task.id
              ? {
                  ...t,
                  status,
                  rank,
                  completedAt:
                    status === task.status
                      ? t.completedAt
                      : status === 'done'
                        ? new Date().toISOString()
                        : null,
                }
              : t,
          )
          .sort((a, b) => a.rank - b.rank || a.number - b.number),
      detail: { taskId: task.id, apply: (t) => ({ ...t, status, rank }) },
      request: () =>
        api(`/projects/${projectId}/tasks/${task.id}`, {
          method: 'PATCH',
          body: status === task.status ? { rank } : { status, rank },
        }),
    })
  }

  function setDue(task: TaskSummary, dueDate: string) {
    change.mutate({
      board: (list) => list.map((t) => (t.id === task.id ? { ...t, dueDate } : t)),
      detail: { taskId: task.id, apply: (t) => ({ ...t, dueDate }) },
      request: () =>
        api(`/projects/${projectId}/tasks/${task.id}`, { method: 'PATCH', body: { dueDate } }),
    })
  }

  /** Deleted at once, with a toast to undo (DESIGN.md: an action that can be undone asks nothing). */
  function remove(task: Pick<Detail, 'id' | 'key' | 'title'>) {
    close()
    change.mutate(
      {
        board: (list) => list.filter((t) => t.id !== task.id),
        request: () => api(`/projects/${projectId}/tasks/${task.id}`, { method: 'DELETE' }),
      },
      {
        onSuccess: () =>
          showUndoToast({
            title: 'Tâche supprimée',
            description: `${task.key} · ${task.title}`,
            onUndo: async () => {
              try {
                await api(`/projects/${projectId}/tasks/${task.id}/restore`, { method: 'POST' })
                await queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY, projectId] })
              } catch (error) {
                toast.error(errorMessage(error))
              }
            },
          }),
      },
    )
  }

  /** Each card's and row's right-click menu. */
  const menu: TaskMenuActions = {
    canEdit,
    meId: me.user.id,
    open,
    expand: (task) => setSearch({ tache: task.key, agrandie: true }, !search.tache),
    copyLink: (task) => void copyTaskLink(projectId, task.key),
    setStatus: (task, status) =>
      change.mutate({
        board: (list) =>
          list.map((t) =>
            t.id === task.id
              ? {
                  ...t,
                  status,
                  completedAt: status === 'done' ? new Date().toISOString() : null,
                }
              : t,
          ),
        detail: { taskId: task.id, apply: (t) => ({ ...t, status }) },
        request: () =>
          api(`/projects/${projectId}/tasks/${task.id}`, { method: 'PATCH', body: { status } }),
      }),
    assign: (task, assigneeId) =>
      change.mutate({
        board: (list) => list.map((t) => (t.id === task.id ? { ...t, assigneeId } : t)),
        detail: { taskId: task.id, apply: (t) => ({ ...t, assigneeId }) },
        request: () =>
          api(`/projects/${projectId}/tasks/${task.id}`, {
            method: 'PATCH',
            body: { assigneeId },
          }),
      }),
    remove: (task) => remove(task),
  }

  const shown = selected && !isPendingTask(selected) ? selected : undefined
  const viewProps = shown
    ? {
        project,
        taskId: shown.id,
        tasks,
        meId: me.user.id,
        canEdit,
        canComment,
        onClose: close,
        onDelete: remove,
      }
    : undefined
  const detail =
    viewProps && !search.agrandie ? (
      <TaskDetail
        key={viewProps.taskId}
        {...viewProps}
        onExpand={() => setSearch({ agrandie: true })}
      />
    ) : null

  return (
    <div className="flex h-full min-h-0">
      {canEdit ? (
        <TopBarAction>
          <Button
            aria-keyshortcuts="T"
            onClick={() => setCreating('todo')}
            className="max-sm:hidden"
          >
            <Plus aria-hidden />
            Nouvelle tâche
            <Shortcut keys={['T']} />
          </Button>
        </TopBarAction>
      ) : null}
      <main className="flex min-h-0 min-w-0 flex-1 flex-col" aria-labelledby="tasks-title">
        <div className="flex min-h-16 flex-none flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-3 sm:px-6">
          <h1 id="tasks-title" className="flex items-center gap-2.5 text-lg font-semibold">
            <TasksDoneIcon className="size-5" />
            Tâches
          </h1>
          <span className="num text-[13px] text-muted-foreground">
            {visible.length}{' '}
            {stagePhase && !filtered ? 'dans l’étape' : visible.length > 1 ? 'tâches' : 'tâche'}
          </span>
          <Segmented label="Affichage" className="ml-auto">
            {[
              { value: 'liste' as const, label: 'Liste' },
              { value: undefined, label: 'Tableau' },
              { value: 'calendrier' as const, label: 'Calendrier' },
            ].map((view) => (
              <SegmentedItem
                key={view.label}
                chosen={search.vue === view.value}
                onClick={() => setSearch({ vue: view.value })}
              >
                {view.label}
              </SegmentedItem>
            ))}
          </Segmented>
        </div>

        <div className="flex flex-none flex-wrap items-center gap-2 px-4 py-3 sm:px-6">
          <FilterMenu
            open={stageMenuOpen}
            onOpenChange={setStageMenuOpen}
            active
            label={
              <>
                {stagePhase ? (
                  <span
                    aria-hidden
                    className="size-2 rounded-full"
                    style={{ background: phaseColor(stagePhase.position) }}
                  />
                ) : null}
                Étape : {stagePhase?.name ?? (stage === NO_PHASE ? 'aucune' : 'toutes')}
              </>
            }
            value={stage}
            onValueChange={(etape) =>
              setSearch({ etape: etape === defaultStage ? undefined : etape })
            }
            items={[
              { value: ALL, label: 'Toutes les étapes' },
              ...project.phases.map((phase) => ({
                value: phase.id,
                label: phase.id === current?.id ? `${phase.name} (en cours)` : phase.name,
              })),
              { value: NO_PHASE, label: 'Hors étape' },
            ]}
          />
          <FilterMenu
            label={
              search.responsable
                ? search.responsable === NOBODY
                  ? 'Sans responsable'
                  : (project.members.find((m) => m.userId === search.responsable)?.name ??
                    'Responsable')
                : 'Responsable'
            }
            active={Boolean(search.responsable)}
            value={search.responsable ?? ALL}
            onValueChange={(value) =>
              setSearch({ responsable: value === ALL ? undefined : value, moi: undefined })
            }
            items={[
              { value: ALL, label: 'Tout le monde' },
              { value: NOBODY, label: 'Sans responsable' },
              ...project.members.map((member) => ({ value: member.userId, label: member.name })),
            ]}
          />
          <FilterMenu
            label={search.etiquette ?? 'Étiquette'}
            active={Boolean(search.etiquette)}
            value={search.etiquette ?? ALL}
            disabled={labels.length === 0}
            onValueChange={(value) => setSearch({ etiquette: value === ALL ? undefined : value })}
            items={[
              { value: ALL, label: 'Toutes les étiquettes' },
              ...labels.map((label) => ({ value: label, label })),
            ]}
          />
          <button
            type="button"
            aria-pressed={Boolean(search.moi)}
            onClick={() =>
              setSearch({ moi: search.moi ? undefined : true, responsable: undefined })
            }
            className={chipClass(Boolean(search.moi))}
          >
            Mes tâches
          </button>
          {filtered ? (
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              onClick={() =>
                setSearch({ responsable: undefined, etiquette: undefined, moi: undefined })
              }
            >
              Effacer les filtres
            </Button>
          ) : null}
        </div>

        {calendar ? (
          <TaskCalendar
            project={project}
            tasks={visible}
            selectedId={selected?.id}
            period={search.periode ?? 'mois'}
            anchor={search.jour}
            canEdit={canEdit}
            shortcuts={!search.agrandie}
            creating={Boolean(creating)}
            onCreatingChange={(next) => setCreating(next ? 'todo' : null)}
            onCreate={(title, dueDate) => create('todo', title, dueDate)}
            onShow={({ period, anchor }) =>
              setSearch({
                ...(period ? { periode: period === 'mois' ? undefined : period } : {}),
                ...(anchor ? { jour: anchor === localDay(new Date()) ? undefined : anchor } : {}),
              })
            }
            onOpen={open}
            onDue={setDue}
            menu={menu}
          />
        ) : tasks.length === 0 && !creating ? (
          <EmptyBoard canEdit={canEdit} onCreate={() => setCreating('todo')} />
        ) : search.vue === 'liste' ? (
          <TaskList
            project={project}
            tasks={visible}
            selectedId={selected?.id}
            canEdit={canEdit}
            creating={creating}
            showPhase={stage === ALL}
            onCreatingChange={setCreating}
            onCreate={create}
            onOpen={open}
            menu={menu}
          />
        ) : (
          <TaskBoard
            project={project}
            tasks={visible}
            selectedId={selected?.id}
            canEdit={canEdit}
            creating={creating}
            onCreatingChange={setCreating}
            onCreate={create}
            onOpen={open}
            onMove={move}
            menu={menu}
          />
        )}
      </main>

      {viewProps && search.agrandie ? (
        <TaskWindow
          key={viewProps.taskId}
          {...viewProps}
          // Its column, as the board shows it: K and J go up and down it.
          siblings={visible.filter((t) => t.status === shown?.status && !isPendingTask(t))}
          onNavigate={(task) => setSearch({ tache: task.key })}
          onCollapse={() => setSearch({ agrandie: undefined })}
        />
      ) : null}
      {wide ? (
        detail ? (
          <aside
            aria-labelledby="task-detail-title"
            className="flex w-[400px] flex-none flex-col border-l"
          >
            {detail}
          </aside>
        ) : null
      ) : (
        <Sheet open={Boolean(detail)} onOpenChange={(next) => !next && close()}>
          <SheetContent
            side="right"
            showCloseButton={false}
            className="w-full gap-0 p-0 sm:max-w-[420px]"
          >
            <SheetTitle className="sr-only">{selected?.title ?? 'Tâche'}</SheetTitle>
            <SheetDescription className="sr-only">Détail de la tâche</SheetDescription>
            {detail}
          </SheetContent>
        </Sheet>
      )}
    </div>
  )
}

const chipClass = (active: boolean) =>
  cn(
    'inline-flex h-7 items-center gap-[7px] rounded-lg border bg-card px-2.5 text-xs whitespace-nowrap text-foreground-2 outline-none hover:border-input focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 aria-pressed:border-info/60 aria-pressed:text-foreground',
    active && 'text-foreground',
  )

/** A filter chip of the mockup, opening the list of its values. */
function FilterMenu({
  label,
  value,
  items,
  active,
  disabled,
  open,
  onOpenChange,
  onValueChange,
}: {
  label: ReactNode
  value: string
  items: { value: string; label: string }[]
  active: boolean
  disabled?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onValueChange: (value: string) => void
}) {
  const [first, ...rest] = items
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger disabled={disabled} className={chipClass(active)}>
        {label}
        <ChevronDown aria-hidden className="size-3" strokeWidth={2.5} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => typeof next === 'string' && onValueChange(next)}
        >
          {first ? (
            <DropdownMenuRadioItem value={first.value}>{first.label}</DropdownMenuRadioItem>
          ) : null}
          {rest.length > 0 ? <DropdownMenuSeparator /> : null}
          {rest.map((item) => (
            <DropdownMenuRadioItem key={item.value} value={item.value}>
              {item.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** No task yet: what a task is for, and how to add one (DESIGN.md: empty states guide). */
function EmptyBoard({ canEdit, onCreate }: { canEdit: boolean; onCreate: () => void }) {
  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <div className="flex max-w-sm flex-col items-center gap-3 text-center">
        <TasksDoneIcon className="size-8" />
        <h2 className="text-base font-semibold">Aucune tâche pour l’instant</h2>
        <p className="text-sm text-muted-foreground">
          Découpez le travail de l’étape en tâches. Liées à un critère, elles le cochent une fois
          terminées.
        </p>
        {canEdit ? (
          <Button variant="outline" onClick={onCreate} className="mt-1">
            <Plus aria-hidden />
            Nouvelle tâche
            <Kbd className="ml-1">C</Kbd>
          </Button>
        ) : null}
      </div>
    </div>
  )
}
