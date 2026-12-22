import { Button } from '@repo/ui/components/button'
import { Card } from '@repo/ui/components/card'
import { cn } from '@repo/ui/lib/utils'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { PhaseFrieze } from '#components/home/phase-frieze'
import { Section } from '#components/page'
import { ProjectIcon } from '#components/project-icon'
import { currentPhase, type ProjectLine } from '#lib/home'
import { formatDay } from '#lib/projects'

/** What fits beside the week's chart. */
const CAP = 3

function status(project: ProjectLine) {
  const phase = currentPhase(project)
  if (project.health === 'at_risk')
    return { text: 'Échéance dépassée', className: 'text-destructive-soft' }
  if (project.health === 'watch') {
    const text = `${project.late} tâche${project.late > 1 ? 's' : ''} à vous en retard`
    return { text, className: 'text-warning-soft' }
  }
  const text = phase
    ? phase.endDate
      ? `${phase.name} jusqu’au ${formatDay(phase.endDate)}`
      : phase.name
    : 'Dans les temps'
  return { text, className: 'text-muted-foreground' }
}

/** Where the user's projects stand, those that need them first. */
export function MyProjects({ projects }: { projects: ProjectLine[] }) {
  const [all, setAll] = useState(false)
  const shown = all ? projects : projects.slice(0, CAP)
  const hidden = projects.length - shown.length
  return (
    <Section
      title="Mes projets"
      aside={<span className="text-[13px] text-muted-foreground">Tâches à vous</span>}
    >
      <Card className="flex-1 gap-0 overflow-hidden py-1.5">
        <ul aria-label="Mes projets">
          {shown.map((project) => {
            const { text, className } = status(project)
            return (
              <li key={project.id}>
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
            Voir les {hidden} autres
          </Button>
        ) : null}
      </Card>
    </Section>
  )
}
