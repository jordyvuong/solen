import { Button } from '@repo/ui/components/button'
import { Card } from '@repo/ui/components/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@repo/ui/components/empty'
import { cn } from '@repo/ui/lib/utils'
import { Link } from '@tanstack/react-router'
import { ChevronDown, FolderOpen } from 'lucide-react'
import { useState } from 'react'
import { PhaseFrieze } from '#components/home/phase-frieze'
import { Section } from '#components/page'
import { ProjectIcon } from '#components/project-icon'
import type { ProjectLine } from '#lib/home'
import { formatDay } from '#lib/projects'

const CAP = 8

function health(project: ProjectLine) {
  if (project.health === 'at_risk')
    return { text: 'À risque', className: 'bg-destructive/15 text-destructive-soft' }
  if (project.health === 'watch')
    return { text: 'À surveiller', className: 'bg-warning/15 text-warning-soft' }
  if (project.status === 'draft' || project.status === 'approved')
    return { text: 'Pas démarré', className: 'bg-foreground/[0.06] text-muted-foreground' }
  return { text: 'Dans les temps', className: 'bg-success/15 text-success-soft' }
}

/** Every open project of the organization, those that need attention first. */
export function Portfolio({ projects }: { projects: ProjectLine[] }) {
  const [filter, setFilter] = useState<'all' | 'at_risk' | 'watch'>('all')
  const [client, setClient] = useState<string>()
  const [all, setAll] = useState(false)
  const clients = [...new Set(projects.flatMap((p) => (p.client ? [p.client] : [])))].sort()
  const ofClient = client ? projects.filter((p) => p.client === client) : projects
  const listed = filter === 'all' ? ofClient : ofClient.filter((p) => p.health === filter)
  const shown = all ? listed : listed.slice(0, CAP)
  const hidden = listed.length - shown.length
  const filters = [
    { key: 'all', label: 'Tous', count: ofClient.length },
    {
      key: 'at_risk',
      label: 'À risque',
      count: ofClient.filter((p) => p.health === 'at_risk').length,
    },
    {
      key: 'watch',
      label: 'À surveiller',
      count: ofClient.filter((p) => p.health === 'watch').length,
    },
  ] as const

  return (
    <div id="portefeuille" className="grid min-w-0 grid-cols-[minmax(0,1fr)]">
      <Section title="Portefeuille">
        {projects.length === 0 ? (
          <Card>
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <FolderOpen />
                </EmptyMedia>
                <EmptyTitle>Aucun projet en cours</EmptyTitle>
                <EmptyDescription>
                  Les projets de l’organisation apparaîtront ici dès leur création.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </Card>
        ) : (
          <Card className="gap-0 overflow-hidden py-0">
            <div
              role="group"
              aria-label="Filtrer le portefeuille"
              className="flex flex-wrap items-center gap-2 border-b px-[18px] py-3"
            >
              {filters.map(({ key, label, count }) => (
                <Button
                  key={key}
                  size="sm"
                  variant={filter === key ? 'default' : 'outline'}
                  aria-pressed={filter === key}
                  onClick={() => setFilter(key)}
                  className="rounded-full"
                >
                  {label} <span className="num">{count}</span>
                </Button>
              ))}
              {clients.length > 0 ? (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button variant="ghost" size="sm" className="ml-auto max-w-52">
                        <span className="truncate">{client ?? 'Tous les clients'}</span>
                        <ChevronDown aria-hidden />
                      </Button>
                    }
                  />
                  <DropdownMenuContent align="end" className="max-h-80 w-56">
                    <DropdownMenuItem onClick={() => setClient(undefined)}>
                      Tous les clients
                    </DropdownMenuItem>
                    {clients.map((name) => (
                      <DropdownMenuItem key={name} onClick={() => setClient(name)}>
                        {name}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
            <ul aria-label="Portefeuille" className="py-1.5">
              {shown.map((project) => {
                const state = health(project)
                return (
                  <li key={project.id}>
                    <Link
                      to="/projets/$projectId"
                      params={{ projectId: project.id }}
                      className="flex min-h-14 items-center gap-3 px-[18px] py-2 hover:bg-foreground/[0.025]"
                    >
                      <ProjectIcon
                        icon={project.icon}
                        className="size-4 flex-none text-muted-foreground"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{project.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {[project.client, project.managers.join(', ')]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                      <PhaseFrieze
                        phases={project.phases}
                        atRisk={project.health === 'at_risk'}
                        className="hidden w-20 flex-none sm:flex"
                      />
                      <span className="num hidden w-14 flex-none text-right text-xs text-muted-foreground md:block">
                        {project.endDate ? formatDay(project.endDate) : ''}
                      </span>
                      <span className="flex w-24 flex-none justify-end">
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap',
                            state.className,
                          )}
                        >
                          {state.text}
                        </span>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
            {listed.length === 0 ? (
              <p className="px-[18px] pb-4 text-[13px] text-muted-foreground">
                Aucun projet dans ce filtre.
              </p>
            ) : null}
            {hidden > 0 ? (
              <Button
                variant="ghost"
                size="sm"
                className="mx-2 mb-2 self-start"
                onClick={() => setAll(true)}
              >
                {hidden === 1 ? 'Voir l’autre projet' : `Voir les ${hidden} autres projets`}
              </Button>
            ) : null}
          </Card>
        )}
      </Section>
    </div>
  )
}
