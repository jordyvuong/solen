import { localDay, monthlyCounts, upcoming } from '@repo/core'
import type { ReactNode } from 'react'
import { AwaitingList } from '#components/home/awaiting-list'
import { Columns } from '#components/home/columns'
import { CountTile } from '#components/home/count-tile'
import { Deadlines } from '#components/home/deadlines'
import { DecisionBand } from '#components/home/decision-band'
import { PassedChart } from '#components/home/passed-chart'
import { Portfolio } from '#components/home/portfolio'
import { ProjectBand } from '#components/home/project-band'
import { awaitingTitle, examine, type AwaitingGate } from '#lib/gates'
import { exposure, type PassedPhase, type ProjectLine } from '#lib/home'
import { formatDay } from '#lib/projects'

const openProject = (projectId: string) => ({
  to: '/projets/$projectId' as const,
  params: { projectId },
})

/**
 * The direction's home: what to decide, where the portfolio stands and what comes
 * due. It reads every project and changes none, so it holds only links.
 */
export function ExecutiveHome({
  awaiting,
  lines,
  passed,
  agenda,
  tasks,
  today,
}: {
  awaiting: AwaitingGate[]
  /** Every open project, those that need attention first. */
  lines: ProjectLine[]
  passed: PassedPhase[]
  agenda: ReactNode
  /** The direction's own tasks, if it has any. */
  tasks: ReactNode
  today: string
}) {
  const atRisk = lines.filter((line) => line.health === 'at_risk')
  const running = lines.filter((l) => l.status === 'in_progress' || l.status === 'acceptance')
  const exposed = lines.find((line) => line.health !== 'on_track')
  const names = new Map(lines.map((line) => [line.id, line.name]))
  const passedDays = passed.map((phase) => localDay(new Date(phase.at)))
  const months = monthlyCounts(today, passedDays)
  const thisMonth = passed.filter((_, i) => passedDays[i]!.startsWith(today.slice(0, 7)))
  const deadlines = upcoming(
    lines.flatMap((line) => [
      ...line.phases
        .filter((phase) => phase.status !== 'done')
        .map((phase) => ({
          id: phase.id,
          date: phase.endDate,
          projectId: line.id,
          title: `${phase.name} · ${line.name}`,
          missing: phase.missing,
        })),
      {
        id: line.id,
        date: line.endDate,
        projectId: line.id,
        title: `Livraison · ${line.name}`,
        missing: 0,
      },
    ]),
    today,
  )

  return (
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
          label="Projets à risque"
          alert={atRisk.length > 0}
          note={atRisk.length > 0 ? 'Échéance dépassée' : 'Aucune échéance dépassée'}
          items={atRisk.map((line) => ({
            id: line.id,
            title: line.name,
            detail: exposure(line),
            target: openProject(line.id),
          }))}
        />
        <CountTile
          label="Projets en cours"
          note={`${running.filter((l) => l.health === 'on_track').length} dans les temps`}
          items={running.map((line) => ({
            id: line.id,
            title: line.name,
            detail: line.client ?? line.managers.join(', '),
            target: openProject(line.id),
          }))}
        />
        <CountTile
          label="Étapes franchies"
          note="ce mois-ci"
          items={thisMonth.map((phase) => ({
            id: phase.id,
            title: phase.phaseName,
            detail: `${names.get(phase.projectId)} · ${formatDay(localDay(new Date(phase.at)))}`,
            target: openProject(phase.projectId),
          }))}
        />
      </div>

      {awaiting.length > 0 ? (
        <DecisionBand gate={awaiting[0]!} />
      ) : exposed ? (
        <ProjectBand project={exposed} />
      ) : null}
      {awaiting.length > 1 ? (
        <AwaitingList awaiting={awaiting.slice(1)} title="À décider ensuite" />
      ) : null}

      <Columns
        main={[<Portfolio projects={lines} />, <PassedChart months={months} />, tasks]}
        side={[agenda, <Deadlines items={deadlines} />]}
      />
    </>
  )
}
