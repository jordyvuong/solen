import { Button } from '@repo/ui/components/button'
import { Card } from '@repo/ui/components/card'
import { cn } from '@repo/ui/lib/utils'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { PhaseFrieze } from '#components/home/phase-frieze'
import { Section } from '#components/page'
import { ProjectIcon } from '#components/project-icon'
import { currentPhase, type HomeProject, type ProjectLine } from '#lib/home'
import { formatDay } from '#lib/projects'

/** What fits beside the week's chart. */
const CAP = 3
/** So few that each one shows its phases: listed for one, as a frieze for two. */
const ROOMY = 2

function status(project: ProjectLine, team: boolean) {
  const phase = currentPhase(project)
  if (project.health === 'at_risk')
    return { text: 'Échéance dépassée', className: 'text-destructive-soft' }
  if (project.health === 'watch') {
    const text = `${project.late} tâche${project.late > 1 ? 's' : ''}${team ? '' : ' à vous'} en retard`
    return { text, className: 'text-warning-soft' }
  }
  const text = phase
    ? phase.endDate
      ? `${phase.name} jusqu’au ${formatDay(phase.endDate)}`
      : phase.name
    : 'Dans les temps'
  return { text, className: 'text-muted-foreground' }
}

/** The phases one under the other, with their state and end date. */
function PhaseList({ phases, atRisk }: { phases: HomeProject['phases']; atRisk: boolean }) {
  return (
    <span className="flex flex-col">
      {phases.map((phase) => {
        const done = phase.status === 'done'
        const open = !done && phase.status !== 'upcoming'
        return (
          <span key={phase.id} className="flex min-h-7 items-center gap-2.5 text-[13px]">
            <span
              aria-hidden
              className={cn(
                'size-2 flex-none rounded-full',
                done
                  ? 'bg-success'
                  : open
                    ? atRisk
                      ? 'bg-destructive'
                      : 'bg-info'
                    : 'bg-foreground/15',
              )}
            />
            <span
              className={cn(
                'min-w-0 flex-1 truncate',
                open ? 'font-medium' : 'text-muted-foreground',
              )}
            >
              {phase.name}
            </span>
            <span className="num flex-none text-xs text-muted-foreground">
              {done
                ? 'Franchie'
                : phase.endDate
                  ? formatDay(phase.endDate)
                  : open
                    ? 'En cours'
                    : ''}
            </span>
          </span>
        )
      })}
    </span>
  )
}

/**
 * Where the user's projects stand, those that need them first. `team`: the ones
 * they manage, counted with everyone's tasks.
 */
export function MyProjects({
  projects,
  team = false,
}: {
  projects: ProjectLine[]
  team?: boolean
}) {
  const [all, setAll] = useState(false)
  const shown = all ? projects : projects.slice(0, CAP)
  const hidden = projects.length - shown.length
  const roomy = projects.length <= ROOMY
  return (
    <Section
      title={team ? 'Santé de mes projets' : 'Mes projets'}
      aside={
        roomy ? null : (
          <span className="text-[13px] text-muted-foreground">
            {team ? 'Tâches ouvertes' : 'Tâches à vous'}
          </span>
        )
      }
    >
      <Card className="flex-1 gap-0 overflow-hidden py-1.5">
        <ul aria-label="Mes projets">
          {shown.map((project) => {
            const { text, className } = status(project, team)
            return (
              <li key={project.id} className={cn(roomy && 'not-first:border-t')}>
                {roomy ? (
                  <Link
                    to="/projets/$projectId"
                    params={{ projectId: project.id }}
                    className="flex flex-col gap-3 px-4 py-2.5 hover:bg-foreground/[0.025]"
                  >
                    <span className="flex items-center gap-3">
                      <ProjectIcon
                        icon={project.icon}
                        className="size-4 flex-none text-muted-foreground"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{project.name}</span>
                        <span className={cn('block truncate text-xs', className)}>{text}</span>
                      </span>
                      <span className="num flex-none text-xs text-muted-foreground">
                        {project.open > 0
                          ? `${project.open} tâche${project.open > 1 ? 's' : ''} ${team ? `ouverte${project.open > 1 ? 's' : ''}` : 'à vous'}`
                          : team
                            ? 'Aucune tâche ouverte'
                            : 'Rien pour vous'}
                      </span>
                    </span>
                    {projects.length === 1 ? (
                      <PhaseList phases={project.phases} atRisk={project.health === 'at_risk'} />
                    ) : (
                      <PhaseFrieze
                        phases={project.phases}
                        atRisk={project.health === 'at_risk'}
                        names
                      />
                    )}
                  </Link>
                ) : (
                  <Link
                    to="/projets/$projectId"
                    params={{ projectId: project.id }}
                    className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-foreground/[0.025]"
                  >
                    <ProjectIcon
                      icon={project.icon}
                      className="size-4 flex-none text-muted-foreground"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{project.name}</span>
                      <span className={cn('block truncate text-xs', className)}>{text}</span>
                    </span>
                    <PhaseFrieze
                      phases={project.phases}
                      atRisk={project.health === 'at_risk'}
                      className="w-20 flex-none"
                    />
                    <span className="num w-6 flex-none text-right text-xs font-semibold">
                      {project.open || ''}
                    </span>
                  </Link>
                )}
              </li>
            )
          })}
        </ul>
        {hidden > 0 ? (
          <Button
            variant="ghost"
            size="sm"
            className="mx-2 self-start"
            onClick={() => setAll(true)}
          >
            {hidden === 1 ? 'Voir l’autre' : `Voir les ${hidden} autres`}
          </Button>
        ) : null}
      </Card>
    </Section>
  )
}
