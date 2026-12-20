import { localDay } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { TopBarAction } from '#components/app-shell/top-bar-slot'
import { CalendarTaskDialog } from '#components/calendar-task-dialog'
import { CalendarView, type CalendarPeriod } from '#components/calendar-view'
import { FilterMenu } from '#components/filter-menu'
import { Segmented, SegmentedItem } from '#components/segmented'
import { Shortcut } from '#components/shortcut'
import { api } from '#lib/api'
import { anchorParam, calendarQuery, useCalendarChange } from '#lib/calendar'
import { useKeyShortcut } from '#lib/key-shortcut'
import { phaseColor } from '#lib/projects'

interface CalendarSearch {
  /** The week or the list, rather than the month (the default). */
  periode?: 'semaine' | 'planning'
  /** A day of the week or month shown; today by default. */
  jour?: string
  /** One project alone. */
  projet?: string
}

/** Whose calendar was last looked at, on this computer. */
const SCOPE_KEY = 'ariane.calendar.scope'
type Scope = 'moi' | 'tout'

const ALL = 'tous'
const isDay = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))

export const Route = createFileRoute('/_app/calendrier')({
  staticData: { title: 'Calendrier' },
  validateSearch: (search: Record<string, unknown>): CalendarSearch => ({
    ...(search.periode === 'semaine' || search.periode === 'planning'
      ? { periode: search.periode }
      : {}),
    ...(isDay(search.jour) ? { jour: search.jour } : {}),
    ...(typeof search.projet === 'string' && search.projet ? { projet: search.projet } : {}),
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(calendarQuery),
  head: () => ({ meta: [{ title: 'Calendrier · Ariane' }] }),
  component: CalendarPage,
})

/** Every project's tasks, meetings and phase ends on one calendar (Calendrier mockup). */
function CalendarPage() {
  const search = Route.useSearch()
  const { me } = Route.useRouteContext()
  const navigate = useNavigate({ from: Route.fullPath })
  const { data } = useQuery(calendarQuery)
  const change = useCalendarChange()
  const [scope, setScope] = useState<Scope>(() =>
    localStorage.getItem(SCOPE_KEY) === 'tout' ? 'tout' : 'moi',
  )
  const [creatingOn, setCreatingOn] = useState<string | null>(null)

  const projects = data?.projects ?? []
  const editable = projects.filter((project) => project.canEditTasks)
  const canCreate = editable.length > 0
  const create = () => setCreatingOn(localDay(new Date()))
  useKeyShortcut('t', create, canCreate)
  useKeyShortcut('c', create, canCreate)

  if (!data) return null

  const only = projects.find((project) => project.id === search.projet)
  const byId = new Map(projects.map((project) => [project.id, project]))
  const inProject = (projectId: string) => !only || projectId === only.id
  const mine = scope === 'moi'

  const tasks = data.tasks.filter(
    (task) => inProject(task.projectId) && (!mine || task.assigneeId === me.user.id),
  )
  const meetings = data.meetings.filter(
    (meeting) => inProject(meeting.projectId) && (!mine || meeting.attending),
  )
  const ends = [
    ...data.phases.map((phase) => ({
      id: phase.id,
      projectId: phase.projectId,
      day: phase.endDate,
      label: `Fin de ${phase.name}`,
      color: phaseColor(phase.position),
    })),
    ...projects.flatMap((project) =>
      project.endDate
        ? [
            {
              id: project.id,
              projectId: project.id,
              day: project.endDate,
              label: 'Livraison',
              color: '#38BDF8' as string | undefined,
            },
          ]
        : [],
    ),
  ]
  const milestones = ends
    .filter((end) => inProject(end.projectId) && (!mine || byId.get(end.projectId)?.member))
    .map((end) => ({ ...end, icon: byId.get(end.projectId)?.icon }))

  function choose(next: Scope) {
    localStorage.setItem(SCOPE_KEY, next)
    setScope(next)
  }
  const setSearch = (next: Partial<CalendarSearch>) =>
    void navigate({ search: (previous) => ({ ...previous, ...next }), replace: true })

  return (
    <div className="flex h-full min-h-0 flex-col">
      {canCreate ? (
        <TopBarAction>
          <Button aria-keyshortcuts="T" onClick={create} className="max-sm:hidden">
            <Plus aria-hidden />
            Nouvelle tâche
            <Shortcut keys={['T']} />
          </Button>
        </TopBarAction>
      ) : null}
      <CalendarView
        heading="h1"
        tasks={tasks.map((task) => ({
          ...task,
          icon: byId.get(task.projectId)?.icon,
          movable: Boolean(byId.get(task.projectId)?.canEditTasks),
        }))}
        meetings={meetings.map((meeting) => ({
          ...meeting,
          icon: byId.get(meeting.projectId)?.icon,
          // A meeting that was held keeps its date.
          movable:
            Boolean(byId.get(meeting.projectId)?.canEditMeetings) && meeting.status !== 'done',
        }))}
        milestones={milestones}
        period={search.periode ?? 'mois'}
        anchor={search.jour}
        shortcuts={creatingOn === null}
        extra={
          <>
            <Segmented label="Qui">
              <SegmentedItem chosen={mine} onClick={() => choose('moi')}>
                Moi
              </SegmentedItem>
              <SegmentedItem chosen={!mine} onClick={() => choose('tout')}>
                Tout
              </SegmentedItem>
            </Segmented>
            <FilterMenu
              label={only?.name ?? 'Tous les projets'}
              active={Boolean(only)}
              value={only?.id ?? ALL}
              onValueChange={(value) => setSearch({ projet: value === ALL ? undefined : value })}
              items={[
                { value: ALL, label: 'Tous les projets' },
                ...projects.map((project) => ({ value: project.id, label: project.name })),
              ]}
            />
          </>
        }
        emptyNotice={
          mine ? (
            <>
              Rien à vous sur cette période.{' '}
              <button
                type="button"
                onClick={() => choose('tout')}
                className="rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                Afficher tout
              </button>
            </>
          ) : (
            'Rien sur cette période : ni tâche à échéance, ni réunion, ni fin d’étape.'
          )
        }
        onShow={({ period, anchor }: { period?: CalendarPeriod; anchor?: string }) =>
          setSearch({
            ...(period ? { periode: period === 'mois' ? undefined : period } : {}),
            ...(anchor ? { jour: anchorParam(anchor) } : {}),
          })
        }
        onAdd={canCreate ? setCreatingOn : undefined}
        onOpenTask={(id) => {
          const task = data.tasks.find((entry) => entry.id === id)
          if (task) {
            void navigate({
              to: '/projets/$projectId/taches',
              params: { projectId: task.projectId },
              search: { tache: task.key },
            })
          }
        }}
        onDue={(id, dueDate) => {
          const task = data.tasks.find((entry) => entry.id === id)
          if (!task) return
          change.mutate({
            apply: (current) => ({
              ...current,
              tasks: current.tasks.map((t) => (t.id === id ? { ...t, dueDate } : t)),
            }),
            request: () =>
              api(`/projects/${task.projectId}/tasks/${id}`, {
                method: 'PATCH',
                body: { dueDate },
              }),
          })
        }}
        onMoveMeeting={({ id, projectId }, startsAt, endsAt) =>
          change.mutate({
            apply: (current) => ({
              ...current,
              meetings: current.meetings.map((m) => (m.id === id ? { ...m, startsAt, endsAt } : m)),
            }),
            request: () =>
              api(`/projects/${projectId}/meetings/${id}`, {
                method: 'PATCH',
                body: { startsAt, endsAt },
              }),
          })
        }
      />
      <CalendarTaskDialog
        day={creatingOn}
        projects={editable}
        projectId={only?.id}
        meId={me.user.id}
        onClose={() => setCreatingOn(null)}
      />
    </div>
  )
}
