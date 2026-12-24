import { localDay, taskSchedule, teamBlockers, weekLoad } from '@repo/core'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { AwaitingList } from '#components/home/awaiting-list'
import { Blockers } from '#components/home/blockers'
import { Columns } from '#components/home/columns'
import { CountTile } from '#components/home/count-tile'
import { DayAgenda } from '#components/home/day-agenda'
import { DecisionBand } from '#components/home/decision-band'
import { ExecutiveHome } from '#components/home/executive'
import { FocusTask } from '#components/home/focus-task'
import { MyProjects } from '#components/home/my-projects'
import { NextTasks } from '#components/home/next-tasks'
import { Ring, Spark, StatTile } from '#components/home/stat-tile'
import { TeamLoad } from '#components/home/team-load'
import { WeekChart } from '#components/home/week-chart'
import { PageBody } from '#components/page'
import { calendarQuery } from '#lib/calendar'
import { awaitingQuery, awaitingTitle, examine } from '#lib/gates'
import { homeQuery, projectLines, type TeamTask } from '#lib/home'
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

const taskItem = (task: TeamTask) => ({
  id: task.id,
  title: task.title,
  detail: task.projectName,
  target: {
    to: '/projets/$projectId/taches' as const,
    params: { projectId: task.projectId },
    search: { tache: task.key },
  },
})

/**
 * "Ce qui m'attend": four counters, one band for what comes first, then the lists by
 * columns. The direction reads the portfolio; who manages a project, their team's
 * state; others, their own week.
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
  const passed = home?.passed ?? null
  const managed = (home?.projects ?? []).filter((project) => project.managed)
  // The direction has its own page, even when it also manages a project.
  const manages = passed === null && managed.length > 0
  const team = home?.team ?? { tasks: [], members: [] }
  const blockers = teamBlockers(team.tasks, today)
  // The direction and a manager read projects with everyone's tasks, others with their own.
  const openTeamTasks = team.tasks.filter((task) => task.status !== 'done')
  const lines = passed
    ? projectLines(home?.projects ?? [], openTeamTasks, today)
    : manages
      ? projectLines(managed, openTeamTasks, today)
      : projectLines(home?.projects ?? [], tasks, today)
  const atRisk = lines.filter((line) => line.health === 'at_risk').length
  const teamLateProjects = new Set(blockers.late.map((t) => t.projectId)).size
  const lateProjects = new Set(schedule.late.map((t) => t.projectId)).size

  const meetings = (calendar?.meetings ?? []).filter(
    (meeting) => meeting.attending && localDay(new Date(meeting.startsAt)) === today,
  )
  const next = meetings.find((m) => m.status !== 'done' && new Date(m.endsAt) > now)
  const projectNames = new Map(calendar?.projects.map((p) => [p.id, p.name]))

  const summary = [
    awaiting.length > 0 ? plural(awaiting.length, 'décision') : null,
    (manages || passed) && atRisk > 0 ? `${plural(atRisk, 'projet')} à risque` : null,
    manages && blockers.late.length > 0
      ? `${plural(blockers.late.length, 'tâche')} en retard dans vos projets`
      : null,
    !manages && schedule.late.length > 0
      ? `${plural(schedule.late.length, 'tâche')} en retard`
      : null,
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

      {passed ? (
        <ExecutiveHome
          awaiting={awaiting}
          lines={lines}
          passed={passed}
          today={today}
          agenda={<DayAgenda meetings={meetings} projectNames={projectNames} />}
          tasks={
            tasks.length > 0 ? (
              <NextTasks title="Mes tâches" tasks={tasks} open={tasks.length} />
            ) : null
          }
        />
      ) : manages ? (
        <>
          <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
            <CountTile
              label="À décider"
              note={awaiting[0]?.projectName ?? 'Aucune demande'}
              items={awaiting.map((gate) => ({
                id: gate.id,
                title: awaitingTitle(gate),
                detail: gate.projectName,
                target: examine(gate),
              }))}
            />
            <CountTile
              label="En retard dans l’équipe"
              alert={blockers.late.length > 0}
              note={
                teamLateProjects > 0
                  ? `sur ${plural(teamLateProjects, 'projet')}`
                  : 'Rien en retard'
              }
              items={blockers.late.map(taskItem)}
            />
            <CountTile
              label="Sans responsable"
              note={blockers.unassigned.length > 0 ? 'À attribuer' : 'Tout est attribué'}
              items={blockers.unassigned.map(taskItem)}
            />
            <CountTile
              label="Projets à risque"
              alert={atRisk > 0}
              note={`sur ${plural(managed.length, 'projet')}`}
              items={lines
                .filter((line) => line.health === 'at_risk')
                .map((line) => ({
                  id: line.id,
                  title: line.name,
                  detail: 'Échéance dépassée',
                  target: { to: '/projets/$projectId', params: { projectId: line.id } },
                }))}
            />
          </div>

          {awaiting.length > 0 ? (
            <DecisionBand gate={awaiting[0]!} />
          ) : focus ? (
            <FocusTask key={focus.id} task={focus} lateAfter={schedule.late.length - 1} />
          ) : null}
          {awaiting.length > 1 ? (
            <AwaitingList awaiting={awaiting.slice(1)} title="À décider ensuite" />
          ) : null}

          <Columns
            main={[
              <Blockers blockers={blockers} members={team.members} />,
              <TeamLoad tasks={team.tasks} members={team.members} today={today} />,
              <NextTasks
                title="Mes tâches"
                tasks={awaiting.length > 0 ? tasks : tasks.filter((t) => t.id !== focus?.id)}
                open={tasks.length}
              />,
            ]}
            side={[
              <DayAgenda meetings={meetings} projectNames={projectNames} />,
              <div id="sante" className="grid">
                <MyProjects projects={lines} team />
              </div>,
            ]}
          />
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
            {awaiting.length > 0 ? (
              <CountTile
                label="À décider"
                note={awaiting[0]!.projectName}
                items={awaiting.map((gate) => ({
                  id: gate.id,
                  title: awaitingTitle(gate),
                  detail: gate.projectName,
                  target: examine(gate),
                }))}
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

          <Columns
            main={[
              <NextTasks tasks={tasks.filter((t) => t.id !== focus?.id)} open={tasks.length} />,
              <WeekChart week={week} today={today} />,
            ]}
            side={[
              <DayAgenda meetings={meetings} projectNames={projectNames} />,
              lines.length > 0 ? <MyProjects projects={lines} /> : null,
            ]}
          />
        </>
      )}
    </PageBody>
  )
}
