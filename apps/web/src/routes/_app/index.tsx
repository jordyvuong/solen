import { localDay, taskSchedule, weekLoad } from '@repo/core'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { AwaitingList } from '#components/home/awaiting-list'
import { DayAgenda } from '#components/home/day-agenda'
import { FocusTask } from '#components/home/focus-task'
import { MyProjects } from '#components/home/my-projects'
import { NextTasks } from '#components/home/next-tasks'
import { Ring, Spark, StatTile } from '#components/home/stat-tile'
import { WeekChart } from '#components/home/week-chart'
import { PageBody } from '#components/page'
import { calendarQuery } from '#lib/calendar'
import { awaitingQuery } from '#lib/gates'
import { homeQuery, projectLines } from '#lib/home'
import { assignedTasksQuery } from '#lib/tasks'

export const Route = createFileRoute('/_app/')({
  staticData: { title: 'Accueil' },
  // Prefetched: no counter shows zero before its list arrives.
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(awaitingQuery),
      context.queryClient.ensureQueryData(assignedTasksQuery),
      context.queryClient.ensureQueryData(homeQuery),
      context.queryClient.ensureQueryData(calendarQuery),
    ]),
  head: () => ({ meta: [{ title: 'Ce qui m’attend · Solen' }] }),
  component: Home,
})

const longDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
const clock = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })
const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`

/**
 * "Ce qui m'attend": four counters, the most urgent task, then the lists. Each block
 * is there for whoever has something to put in it, at the same place.
 */
function Home() {
  const { me } = Route.useRouteContext()
  const { data: awaiting = [] } = useQuery(awaitingQuery)
  const { data: mine } = useQuery(assignedTasksQuery)
  const { data: home } = useQuery(homeQuery)
  const { data: calendar } = useQuery(calendarQuery)

  const now = new Date()
  const today = localDay(now)
  const tasks = mine?.tasks ?? []
  const schedule = taskSchedule(tasks, today)
  const focus = schedule.late[0] ?? schedule.today[0] ?? schedule.week[0] ?? schedule.later[0]
  const completedDays = (home?.completed ?? []).map((at) => localDay(new Date(at)))
  const week = weekLoad(
    today,
    completedDays,
    tasks.map((task) => task.dueDate),
  )
  const doneThisWeek = week.reduce((sum, d) => sum + d.done, 0)
  const doneToday = completedDays.filter((day) => day === today).length
  const lines = projectLines(home?.projects ?? [], tasks, today)
  const lateProjects = new Set(schedule.late.map((t) => t.projectId)).size

  const meetings = (calendar?.meetings ?? []).filter(
    (meeting) => meeting.attending && localDay(new Date(meeting.startsAt)) === today,
  )
  const next = meetings.find((m) => m.status !== 'done' && new Date(m.endsAt) > now)
  const projectNames = new Map(calendar?.projects.map((p) => [p.id, p.name]))

  const summary = [
    awaiting.length > 0 ? plural(awaiting.length, 'décision') : null,
    schedule.late.length > 0 ? `${plural(schedule.late.length, 'tâche')} en retard` : null,
    schedule.today.length > 0 ? `${plural(schedule.today.length, 'tâche')} pour aujourd’hui` : null,
    meetings.length > 0 ? plural(meetings.length, 'réunion') : null,
  ].filter(Boolean)

  return (
    <PageBody>
      <div>
        <p className="text-[13px] text-muted-foreground first-letter:uppercase">
          {longDay.format(now)}
        </p>
        <h1 className="mt-1.5 text-[28px] leading-9 font-semibold tracking-[-0.02em]">
          Bonjour {me.user.name.split(' ')[0]}
        </h1>
        <p className="mt-1.5 text-[15px] text-muted-foreground">
          {summary.length > 0
            ? `Ce qui vous attend : ${summary.join(', ')}.`
            : 'Rien ne vous attend aujourd’hui.'}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        {awaiting.length > 0 ? (
          <StatTile
            to="/"
            hash="a-decider"
            label="À décider"
            value={awaiting.length}
            note={awaiting[0]!.projectName}
          />
        ) : null}
        <StatTile
          to="/mes-taches"
          label="En retard"
          value={schedule.late.length}
          alert={schedule.late.length > 0}
          note={lateProjects > 0 ? `sur ${plural(lateProjects, 'projet')}` : 'Rien en retard'}
        />
        <StatTile
          to="/mes-taches"
          label="Pour aujourd’hui"
          value={schedule.today.length}
          note={
            doneToday > 0
              ? `${plural(doneToday, 'tâche')} déjà terminée${doneToday > 1 ? 's' : ''}`
              : schedule.today.length > 0
                ? 'À terminer ce soir'
                : 'Rien pour aujourd’hui'
          }
          visual={
            schedule.today.length + doneToday > 0 ? (
              <Ring done={doneToday} total={schedule.today.length + doneToday} />
            ) : null
          }
        />
        <StatTile
          to="/calendrier"
          label="Prochaine réunion"
          value={next ? clock.format(new Date(next.startsAt)) : '—'}
          note={next?.title ?? 'Plus de réunion aujourd’hui'}
        />
        {awaiting.length === 0 ? (
          <StatTile
            to="/mes-taches"
            label="Faites cette semaine"
            value={doneThisWeek}
            note="Depuis lundi"
            visual={<Spark values={week.slice(0, 5).map((d) => d.done)} />}
          />
        ) : null}
      </div>

      {awaiting.length > 0 ? <AwaitingList awaiting={awaiting} /> : null}

      {focus ? (
        <FocusTask key={focus.id} task={focus} lateAfter={schedule.late.length - 1} />
      ) : null}

      {/* By rows: two blocks side by side start and end together. */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-3.5 gap-y-7 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <NextTasks tasks={tasks.filter((t) => t.id !== focus?.id)} open={tasks.length} />
        <DayAgenda meetings={meetings} projectNames={projectNames} />
        <WeekChart week={week} today={today} />
        {lines.length > 0 ? <MyProjects projects={lines} /> : null}
      </div>
    </PageBody>
  )
}
