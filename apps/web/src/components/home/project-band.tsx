import { buttonVariants } from '@repo/ui/components/button'
import { Card } from '@repo/ui/components/card'
import { Link, useNavigate } from '@tanstack/react-router'
import { Shortcut } from '#components/shortcut'
import { currentPhase, exposure, type ProjectLine } from '#lib/home'
import { useEnter } from '#lib/use-enter'

/** The most exposed project, in one band, when no decision awaits. */
export function ProjectBand({ project }: { project: ProjectLine }) {
  const navigate = useNavigate()
  const target = { to: '/projets/$projectId' as const, params: { projectId: project.id } }
  useEnter(() => void navigate(target))
  const phase = currentPhase(project)

  return (
    <Card
      role="region"
      aria-label="Projet le plus exposé"
      className="flex-row flex-wrap items-center gap-x-6 gap-y-3 bg-secondary px-[18px] py-4"
    >
      <div className="min-w-0 flex-[1_1_320px]">
        <p className="num truncate text-xs text-muted-foreground">
          <span
            className={`font-medium ${project.health === 'at_risk' ? 'text-destructive-soft' : 'text-warning-soft'}`}
          >
            {exposure(project)}
            {' · '}
          </span>
          {[phase?.name, project.client, project.managers.join(', ')].filter(Boolean).join(' · ')}
        </p>
        <h2 className="mt-1 line-clamp-2 text-lg leading-6 font-semibold tracking-[-0.02em]">
          {project.name}
        </h2>
      </div>
      {phase && phase.missing > 0 ? (
        <span className="num text-[13px] whitespace-nowrap text-warning-soft">
          {phase.missing} critère{phase.missing > 1 ? 's' : ''} manquant
          {phase.missing > 1 ? 's' : ''}
        </span>
      ) : null}
      <Link {...target} aria-keyshortcuts="Enter" className={buttonVariants()}>
        Ouvrir le projet <Shortcut keys={['Enter']} />
      </Link>
    </Card>
  )
}
