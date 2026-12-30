import {
  canEditProject,
  canEditTasks,
  canExportProject,
  isReadOnly,
  PROJECT_COVER_COUNT,
  type PhaseStatus,
} from '@repo/core'
import { Badge } from '@repo/ui/components/badge'
import { Button } from '@repo/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@repo/ui/components/empty'
import { Popover, PopoverContent, PopoverTrigger } from '@repo/ui/components/popover'
import { Progress } from '@repo/ui/components/progress'
import { cn } from '@repo/ui/lib/utils'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link, notFound, useNavigate } from '@tanstack/react-router'
import { Check, Flag, ImageIcon, MoreHorizontal, Plus } from 'lucide-react'
import { useState } from 'react'
import { SlackChannel } from '#components/slack-channel'
import { SoonTag } from '#components/app-shell/soon'
import { FilesFolderIcon, FolderIcon } from '#components/icons'
import { PhasesSheet } from '#components/phases-sheet'
import { ProjectDetailsSheet } from '#components/project-details-sheet'
import { ProjectMark } from '#components/project-mark'
import { PhaseTasks } from '#components/phase-tasks'
import { ProjectProgress } from '#components/project-progress'
import { ProjectTeam } from '#components/project-team'
import { useTrashProject } from '#components/trash-project'
import { api, ApiError } from '#lib/api'
import { exportProject } from '#lib/export'
import { useProjectChange } from '#lib/project-change'
import { TEMPLATES } from '#lib/project-templates'
import {
  formatDay,
  formatRange,
  projectCover,
  projectQuery,
  PROJECT_STATUS_LABELS,
  type Phase,
  type Project,
} from '#lib/projects'

/** The edit panel open on the page, in the URL: the palette opens it, Back closes it. */
type Panel = 'projet' | 'phases'

export const Route = createFileRoute('/_app/projets/$projectId')({
  staticData: { title: 'Projets' },
  validateSearch: (search: Record<string, unknown>): { modifier?: Panel } =>
    search.modifier === 'projet' || search.modifier === 'phases'
      ? { modifier: search.modifier }
      : {},
  loader: async ({ context, params }) => {
    try {
      const project = await context.queryClient.ensureQueryData(projectQuery(params.projectId))
      return { crumb: project.name }
    } catch (error) {
      // Unknown, or not visible to this user: the API does not tell them apart.
      if (error instanceof ApiError && error.status === 404) throw notFound()
      throw error
    }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.crumb ?? 'Projet'} · Solen` }],
  }),
  notFoundComponent: ProjectNotFound,
  component: ProjectPage,
})

/** Project page: cover, header, phase timeline, then the work and the team. */
function ProjectPage() {
  const { projectId } = Route.useParams()
  const { me } = Route.useRouteContext()
  const { modifier } = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const { data: project, error } = useQuery(projectQuery(projectId))
  const trash = useTrashProject()
  if (error instanceof ApiError && error.status === 404) return <ProjectNotFound />
  if (!project) return null

  const access = { orgRole: me.role ?? 'member', projectRole: project.myRole }
  const canEdit = canEditProject(access) && !isReadOnly(project.status)
  // A closed project is read-only, and can still be taken out.
  const canExport = canExportProject(access)
  const managers = project.members.filter((member) => member.role === 'project_manager')
  const dates = formatRange(project.startDate, project.endDate, '→')
  const panel = canEdit ? modifier : undefined
  const openPanel = (next: Panel | undefined) =>
    void navigate({ search: next ? { modifier: next } : {}, replace: !next })

  return (
    <article>
      <div
        className="relative mx-3 mt-3 h-[120px] rounded-[14px]"
        style={{ background: projectCover(project.cover) }}
      >
        {canEdit ? <CoverPicker project={project} /> : null}
      </div>
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 pb-10 sm:px-8">
        <header className="grid grid-cols-[64px_minmax(0,1fr)] gap-x-5 sm:grid-cols-[80px_minmax(0,1fr)_auto]">
          <div className="relative -mt-8 flex size-16 items-center justify-center rounded-[18px] border border-input bg-card ring-4 ring-panel sm:size-20 sm:rounded-[20px]">
            <ProjectMark
              projectId={project.id}
              name={project.name}
              labelled
              className="size-12 sm:size-14"
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5 pt-4">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl leading-tight font-semibold tracking-[-0.02em]">
                {project.name}
              </h1>
              <Badge variant="secondary">{PROJECT_STATUS_LABELS[project.status]}</Badge>
            </div>
            <p className="num text-sm text-muted-foreground">
              {[
                project.client,
                dates,
                managers.length > 0
                  ? `${managers.map((m) => m.name).join(', ')}, chef${managers.length > 1 ? 's' : ''} de projet`
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {project.objective ? (
              <p className="mt-1 max-w-[72ch] text-sm leading-relaxed whitespace-pre-line text-foreground-2">
                {project.objective}
              </p>
            ) : null}
          </div>
          <div className="col-span-2 flex gap-2 pt-4 sm:col-span-1">
            <SlackChannel projectId={project.id} />
            {/* Sharing with external guests comes with phase gates. */}
            <Button variant="outline" disabled className="max-sm:hidden">
              Partager
              <SoonTag className="ml-0" />
            </Button>
            {canExport ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={<Button variant="outline" size="icon" aria-label="Plus d’actions" />}
                >
                  <MoreHorizontal aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuGroup>
                    {canEdit ? (
                      <>
                        <DropdownMenuItem onClick={() => openPanel('projet')}>
                          Modifier le projet
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => openPanel('phases')}>
                          Modifier les phases
                        </DropdownMenuItem>
                      </>
                    ) : null}
                    <DropdownMenuItem onClick={() => exportProject(project.id)}>
                      Exporter le projet
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                  {canEdit ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onClick={() => trash.ask(project)}>
                        Mettre à la corbeille
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        </header>

        <Timeline
          phases={project.phases}
          onEdit={canEdit ? () => openPanel('phases') : undefined}
        />

        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex min-w-0 flex-col gap-5">
            <ProjectProgress
              project={project}
              viewer={{ userId: me.user.id, orgRole: me.role ?? 'member' }}
              onEditPhases={canEdit ? () => openPanel('phases') : undefined}
            />
            <PhaseTasks
              project={project}
              canComplete={
                canEditTasks({ orgRole: me.role ?? 'member', projectRole: project.myRole }) &&
                !isReadOnly(project.status)
              }
            />
            <GettingStarted project={project} />
            <SoonCard
              icon={<FilesFolderIcon />}
              title="Aucun fichier"
              description="Ils resteront sur vos serveurs."
              action="Déposer des fichiers"
            />
          </div>
          <aside aria-label="Équipe et échéances" className="flex flex-col gap-5">
            <ProjectTeam
              project={project}
              meId={me.user.id}
              organizationId={me.organization?.id ?? ''}
              canEdit={canEdit}
            />
            <Deadlines project={project} />
          </aside>
        </div>
      </div>
      {trash.dialog}
      {canEdit ? (
        <>
          <ProjectDetailsSheet
            project={project}
            open={panel === 'projet'}
            onOpenChange={(open) => openPanel(open ? 'projet' : undefined)}
          />
          <PhasesSheet
            project={project}
            open={panel === 'phases'}
            onOpenChange={(open) => openPanel(open ? 'phases' : undefined)}
          />
        </>
      ) : null}
    </article>
  )
}

/** "Modifier la couverture": one of the pastel covers. */
function CoverPicker({ project }: { project: Project }) {
  const change = useProjectChange(project.id)
  const choose = (cover: number) =>
    change.mutate({
      apply: (current) => ({ ...current, cover }),
      request: () => api(`/projects/${project.id}`, { method: 'PATCH', body: { cover } }),
    })
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Modifier la couverture"
            className="absolute top-3 right-3 border-transparent bg-background/60 backdrop-blur-sm hover:bg-background/80"
          />
        }
      >
        <ImageIcon aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-auto">
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Couverture</legend>
          <div className="flex gap-2">
            {Array.from({ length: PROJECT_COVER_COUNT }, (_, cover) => (
              <label
                key={cover}
                className={cn(
                  'h-10 w-16 cursor-pointer rounded-lg ring-offset-2 ring-offset-popover has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50',
                  project.cover === cover && 'ring-2 ring-info',
                )}
                style={{ background: projectCover(cover) }}
              >
                <input
                  type="radio"
                  name="cover"
                  checked={project.cover === cover}
                  onChange={() => choose(cover)}
                  className="sr-only"
                />
                <span className="sr-only">Couverture {cover + 1}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </PopoverContent>
    </Popover>
  )
}

const PHASE_STATUS_TEXT: Record<PhaseStatus, string> = {
  upcoming: 'à venir',
  in_progress: 'en cours',
  in_review: 'en validation',
  done: 'terminée',
}

/** The phases side by side (DESIGN.md "Frise d'étapes"): done, current, to come. */
function Timeline({ phases, onEdit }: { phases: Phase[]; onEdit?: () => void }) {
  if (phases.length === 0) {
    return (
      <section aria-label="Étapes du projet" className="rounded-xl border bg-card">
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Pas encore de phase</EmptyTitle>
            <EmptyDescription>
              Les phases découpent le projet en étapes, chacune fermée par une validation.
            </EmptyDescription>
          </EmptyHeader>
          {onEdit ? (
            <EmptyContent>
              <Button variant="outline" onClick={onEdit}>
                <Plus aria-hidden />
                Ajouter des phases
              </Button>
            </EmptyContent>
          ) : null}
        </Empty>
      </section>
    )
  }

  return (
    <section aria-label="Étapes du projet" className="overflow-hidden rounded-xl border bg-card">
      <ol className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
        {phases.map((phase, index) => {
          const current = phase.status === 'in_progress' || phase.status === 'in_review'
          return (
            <li
              key={phase.id}
              className={cn(
                'flex flex-col gap-2.5 px-[18px] py-4',
                index > 0 && 'border-l',
                current && 'bg-info/6',
              )}
            >
              <div className="flex items-center gap-2.5">
                <PhaseMark status={phase.status} />
                <span
                  className={cn(
                    'truncate text-sm',
                    current ? 'font-semibold' : 'font-medium',
                    phase.status === 'upcoming' && 'text-muted-foreground',
                  )}
                >
                  {phase.name}
                </span>
                <span className="sr-only">, {PHASE_STATUS_TEXT[phase.status]}</span>
              </div>
              <div
                aria-hidden
                className={cn(
                  'h-1 rounded-full',
                  phase.status === 'done' ? 'bg-success' : current ? 'bg-info' : 'bg-foreground/10',
                )}
              />
              <span className="num text-xs text-muted-foreground">
                {formatRange(phase.startDate, phase.endDate) ?? 'Sans dates'}
              </span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function PhaseMark({ status }: { status: PhaseStatus }) {
  if (status === 'done') {
    return (
      <span className="flex size-[18px] flex-none items-center justify-center rounded-full bg-success text-background">
        <Check aria-hidden className="size-3" strokeWidth={3} />
      </span>
    )
  }
  if (status === 'upcoming') {
    // DESIGN.md: planned is dashed, done is solid.
    return (
      <span className="size-[18px] flex-none rounded-full border-2 border-dashed border-input" />
    )
  }
  return (
    <span className="flex size-[18px] flex-none items-center justify-center rounded-full border-2 border-info">
      <span className="size-2 rounded-full bg-info" />
    </span>
  )
}

const HIDE_KEY = (projectId: string) => `solen.getting-started.${projectId}`

function readHidden(projectId: string) {
  try {
    return localStorage.getItem(HIDE_KEY(projectId)) === 'hidden'
  } catch {
    return false
  }
}

/** "le 6 janv.", "aujourd’hui" or "à l’instant": when the project was created. */
function createdWhen(createdAt: string) {
  const created = new Date(createdAt)
  const minutes = (Date.now() - created.getTime()) / 60_000
  if (minutes < 10) return 'à l’instant'
  if (created.toDateString() === new Date().toDateString()) return 'aujourd’hui'
  return `le ${formatDay(createdAt.slice(0, 10))}`
}

/**
 * "Pour bien démarrer": the first steps of a new project.
 * Hidden per browser once dismissed.
 */
function GettingStarted({ project }: { project: Project }) {
  const [hidden, setHidden] = useState(() => readHidden(project.id))
  if (hidden) return null

  const template = TEMPLATES.find((t) => t.id === project.template)
  const steps: { label: string; spec?: boolean }[] = [
    // Guests do not see the working documents.
    { label: 'Rédiger le cahier des charges', spec: project.myRole !== 'guest' },
    { label: 'Planifier la réunion de lancement' },
    { label: 'Assigner les premières tâches' },
  ]
  const total = steps.length + 1

  function hide() {
    setHidden(true)
    try {
      localStorage.setItem(HIDE_KEY(project.id), 'hidden')
    } catch {
      // Private browsing: hidden until the page is reloaded.
    }
  }

  return (
    <section
      aria-labelledby="getting-started"
      className="overflow-hidden rounded-xl border bg-card"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 p-[18px]">
        <div className="min-w-0 flex-1">
          <h2 id="getting-started" className="text-base font-semibold">
            Pour bien démarrer
          </h2>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Trois actions, et le projet est prêt à avancer.
          </p>
        </div>
        <span className="num text-[13px] text-muted-foreground">1 sur {total}</span>
        <Progress
          value={(1 / total) * 100}
          aria-label="Avancement des premiers pas"
          className="w-[120px] *:data-[slot=progress-track]:h-1.5 **:data-[slot=progress-indicator]:bg-success"
        />
        <Button variant="ghost" size="sm" onClick={hide}>
          Masquer
        </Button>
      </div>
      <ol>
        <li className="flex items-center gap-3.5 border-t px-[18px] py-3.5">
          <span className="flex size-[22px] flex-none items-center justify-center rounded-full bg-success text-background">
            <Check aria-hidden className="size-3.5" strokeWidth={3} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-muted-foreground line-through">
              Créer le projet<span className="sr-only"> (fait)</span>
            </div>
            <div className="mt-0.5 text-[13px] text-muted-foreground">
              Fait {createdWhen(project.createdAt)}
              {template ? `, avec le modèle ${template.name}` : ''}
            </div>
          </div>
        </li>
        {steps.map(({ label, spec }, index) => (
          <li key={label} className="flex items-center gap-3.5 border-t px-[18px] py-3.5">
            <span className="num flex size-[22px] flex-none items-center justify-center rounded-full border-[1.5px] border-input text-xs text-muted-foreground">
              {index + 2}
            </span>
            {spec ? (
              <Link
                to="/projets/$projectId/cahier-des-charges"
                params={{ projectId: project.id }}
                className="min-w-0 flex-1 text-sm font-medium hover:underline"
              >
                {label}
              </Link>
            ) : (
              <>
                <span className="min-w-0 flex-1 text-sm font-medium text-muted-foreground">
                  {label}
                </span>
                <SoonTag className="ml-0" />
              </>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}

/** Empty state of a block whose feature comes later (tasks, files). */
function SoonCard({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode
  title: string
  description: string
  action: React.ReactNode
}) {
  return (
    <section className="flex rounded-xl border bg-card">
      {/* The buttons line up from one card to the next, whatever the text length. */}
      <Empty className="justify-start">
        <EmptyHeader>
          <EmptyMedia className="[&_svg]:size-[22px]">{icon}</EmptyMedia>
          <EmptyTitle>{title}</EmptyTitle>
          <EmptyDescription>{description}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="mt-auto">
          <Button variant="outline" disabled>
            {action}
            <SoonTag className="ml-0" />
          </Button>
        </EmptyContent>
      </Empty>
    </section>
  )
}

/** The next phase ends, then the project's. */
function Deadlines({ project }: { project: Project }) {
  const today = new Date().toISOString().slice(0, 10)
  const items = [
    ...project.phases
      .filter((phase) => phase.endDate && phase.endDate >= today)
      .map((phase) => ({ label: `Fin de ${phase.name}`, date: phase.endDate as string })),
    ...(project.endDate && project.endDate >= today
      ? [{ label: 'Fin du projet', date: project.endDate }]
      : []),
  ]
    .sort((a, b) => a.date.localeCompare(b.date))
    .filter((item, index, all) => all.findIndex((other) => other.date === item.date) === index)
    .slice(0, 4)

  return (
    <section
      aria-labelledby="deadlines"
      className="flex flex-col gap-3 rounded-xl border bg-card px-5 py-[18px]"
    >
      <h2 id="deadlines" className="text-base font-semibold">
        Échéances
      </h2>
      {items.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">Aucune échéance datée à venir.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((item) => (
            <li key={item.label} className="flex items-center gap-3 text-sm">
              <Flag aria-hidden className="size-4 flex-none text-muted-foreground" />
              <span className="flex-1">{item.label}</span>
              <span className="num text-xs text-muted-foreground">{formatDay(item.date)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function ProjectNotFound() {
  return (
    <div className="px-4 py-16">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FolderIcon />
          </EmptyMedia>
          <EmptyTitle>Projet introuvable</EmptyTitle>
          <EmptyDescription>
            Il n’existe pas, ou vous ne faites pas partie de son équipe.
          </EmptyDescription>
        </EmptyHeader>
        <Button nativeButton={false} render={<Link to="/" />} variant="outline">
          Retour à l’accueil
        </Button>
      </Empty>
    </div>
  )
}
