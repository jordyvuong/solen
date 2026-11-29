import {
  canBeApprover,
  hasProjectManager,
  PROJECT_COVER_COUNT,
  suggestProjectCode,
  type ProjectModule,
  type ProjectRole,
} from '@repo/core'
import { Button } from '@repo/ui/components/button'
import { Switch } from '@repo/ui/components/switch'
import { cn } from '@repo/ui/lib/utils'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, Check } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { SoonTag } from '#components/app-shell/soon'
import { FormMessage } from '#components/auth-shell'
import { PhaseCalendar } from '#components/phase-calendar'
import { PhaseListEditor, type DraftPhase } from '#components/phase-list-editor'
import { ProjectEssentials } from '#components/project-essentials'
import { ProjectPeople } from '#components/project-people'
import { useUndoCreation } from '#components/undo-creation'
import { api, ApiError } from '#lib/api'
import { errorMessage } from '#lib/messages'
import { schedule, TEMPLATES, type ProjectTemplate } from '#lib/project-templates'
import {
  clientSuggestions,
  daysBetween,
  essentialsErrors,
  formatRange,
  PROJECTS_KEY,
  type Essentials,
  projectQuery,
  projectsQuery,
  type Project,
} from '#lib/projects'

interface Search {
  /** Where the "Nouveau projet" window sent us: a copy of a project, or a blank page. */
  depart?: 'copie' | 'vierge'
  /** The project copied. */
  source?: string
}

export const Route = createFileRoute('/_app/projets/nouveau')({
  staticData: { title: 'Nouveau projet', focus: true },
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...(search.depart === 'copie' || search.depart === 'vierge' ? { depart: search.depart } : {}),
    ...(typeof search.source === 'string' ? { source: search.source } : {}),
  }),
  loaderDeps: ({ search }) => ({ source: search.depart === 'copie' ? search.source : undefined }),
  loader: async ({ context, deps }) => {
    const [projects, source] = await Promise.all([
      context.queryClient.ensureQueryData(projectsQuery),
      // A project gone or out of sight: start from the default template instead.
      deps.source
        ? context.queryClient.ensureQueryData(projectQuery(deps.source)).catch(() => null)
        : null,
    ])
    return { projects, source }
  },
  head: () => ({ meta: [{ title: 'Nouveau projet · Ariane' }] }),
  component: NewProject,
})

type Step = 1 | 2 | 3

const STEPS: { title: string; hint: string }[] = [
  { title: 'L’essentiel', hint: 'Nom, client, dates' },
  { title: 'Les phases', hint: 'Proposées par le modèle' },
  { title: 'Les personnes', hint: 'Responsables, valideurs, invités' },
]

const COPY = 'copy'

const withKeys = (
  phases: { name: string; weeks: number; criteria: string[]; approverIds?: string[] }[],
): DraftPhase[] => phases.map((phase) => ({ ...phase, key: crypto.randomUUID() }))

/** Phases of a copied project, as weeks laid end to end (its dates do not carry over). */
function copiedPhases(source: Project) {
  return source.phases.map((phase) => ({
    name: phase.name,
    criteria: phase.criteria.map((criterion) => criterion.label),
    approverIds: phase.approverIds,
    weeks:
      phase.startDate && phase.endDate
        ? Math.min(
            12,
            Math.max(1, Math.ceil((daysBetween(phase.startDate, phase.endDate) + 1) / 7)),
          )
        : 1,
  }))
}

function NewProject() {
  const { source } = Route.useLoaderData()
  const { depart } = Route.useSearch()
  // A new starting point (from the window, while already here) starts over.
  return <Wizard key={`${depart ?? 'modele'}-${source?.id ?? ''}`} />
}

/**
 * Project creation in three short screens (cahier des charges, "Création de
 * projet"; Création mockups): the essentials, the phases, the people.
 */
function Wizard() {
  const { me } = Route.useRouteContext()
  const { projects, source } = Route.useLoaderData()
  const { depart } = Route.useSearch()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const announceCreated = useUndoCreation()

  const templates: ProjectTemplate[] = source
    ? [{ id: COPY, name: `Copie de ${source.name}`, phases: copiedPhases(source) }, ...TEMPLATES]
    : TEMPLATES
  const firstTemplate = source
    ? COPY
    : depart === 'vierge'
      ? 'blank'
      : (TEMPLATES[0]?.id ?? 'blank')

  const [step, setStep] = useState<Step>(1)
  const [essentials, setEssentials] = useState<Essentials>(() => ({
    name: '',
    code: '',
    client: source?.client ?? '',
    startDate: '',
    endDate: '',
    objective: '',
    icon: source?.icon ?? 'square',
    cover: Math.floor(Math.random() * PROJECT_COVER_COUNT),
  }))
  const [modules] = useState<ProjectModule[]>(() => source?.modules ?? [])
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})
  const [templateId, setTemplateId] = useState(firstTemplate)
  const [phases, setPhases] = useState<DraftPhase[]>(() =>
    withKeys(templates.find((t) => t.id === firstTemplate)?.phases ?? []),
  )
  const [lastAdded, setLastAdded] = useState<string>()
  const [roles, setRoles] = useState<Record<string, ProjectRole>>(() => {
    const team: Record<string, ProjectRole> = Object.fromEntries(
      (source?.members ?? []).map((member) => [member.userId, member.role]),
    )
    if (!team[me.user.id]) {
      team[me.user.id] = hasProjectManager(Object.values(team)) ? 'contributor' : 'project_manager'
    }
    return team
  })

  /** Unless chosen per phase: the team's approvers validate each phase. */
  const defaultApprovers = Object.entries(roles)
    .filter(([, role]) => role === 'approver')
    .map(([userId]) => userId)

  const takenCodes = projects.map((project) => project.code)
  const code = essentials.code || suggestProjectCode(essentials.name || 'Projet', takenCodes)
  const clients = clientSuggestions(projects)

  const dates = essentials.startDate
    ? schedule(
        essentials.startDate,
        phases.map((phase) => phase.weeks),
      )
    : undefined

  const create = useMutation({
    mutationFn: () => {
      const lastEnd = dates?.at(-1)?.endDate
      const template = TEMPLATES.find((t) => t.id === templateId && t.phases.length > 0)
      return api<Project>('/projects', {
        method: 'POST',
        body: {
          name: essentials.name.trim(),
          code,
          icon: essentials.icon,
          cover: essentials.cover,
          template: template?.id ?? null,
          client: essentials.client.trim() || null,
          objective: essentials.objective.trim() || null,
          startDate: essentials.startDate || null,
          endDate: essentials.endDate || lastEnd || null,
          modules,
          phases: phases.map((phase, index) => ({
            name: phase.name.trim() || `Phase ${index + 1}`,
            startDate: dates?.[index]?.startDate ?? null,
            endDate: dates?.[index]?.endDate ?? null,
            criteria: phase.criteria,
            // Only those who still validate (roles may have changed since).
            approverIds: (phase.approverIds ?? defaultApprovers).filter((id) =>
              canBeApprover(roles[id] ?? null),
            ),
          })),
          members: Object.entries(roles).map(([userId, role]) => ({ userId, role })),
        },
      })
    },
    onSuccess: async (project) => {
      queryClient.setQueryData([...PROJECTS_KEY, project.id], project)
      await queryClient.invalidateQueries({ queryKey: PROJECTS_KEY, exact: true })
      // Replace: going back from the project should not reopen the finished form.
      await navigate({
        to: '/projets/$projectId',
        params: { projectId: project.id },
        replace: true,
      })
      announceCreated(project)
    },
    onError: (error) => {
      // Taken by a project this user does not see: back to the field to change it.
      if (error instanceof ApiError && error.code === 'code_taken') {
        setErrors({ code: errorMessage(error) })
        setStep(1)
      }
    },
  })

  function change(next: Partial<Essentials>) {
    setEssentials((current) => ({ ...current, ...next }))
    // An error goes as soon as its field changes.
    setErrors((current) => {
      const rest = { ...current }
      for (const key of Object.keys(next)) delete rest[key]
      return rest
    })
  }

  function validateEssentials() {
    const next = essentialsErrors(essentials, code, takenCodes)
    setErrors(next)
    return Object.keys(next).length === 0
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (step === 1) {
      if (validateEssentials()) setStep(2)
    } else if (step === 2) {
      setStep(3)
    } else if (!hasProjectManager(Object.values(roles))) {
      setErrors({ roles: 'Choisissez au moins un chef de projet.' })
    } else {
      setErrors({})
      create.mutate()
    }
  }

  const summaries = [
    [
      essentials.name.trim(),
      formatRange(essentials.startDate || null, essentials.endDate || null, '→'),
    ]
      .filter(Boolean)
      .join(' · '),
    phases.length === 0 ? 'Aucune phase' : `${phases.length} phase${phases.length > 1 ? 's' : ''}`,
    '',
  ]

  return (
    <form noValidate onSubmit={onSubmit} className="flex min-h-full flex-col">
      <div className="mx-auto flex w-full max-w-[1080px] flex-1 flex-col gap-6 px-4 pt-7 pb-6 sm:px-10">
        <nav
          aria-label="Étapes de création"
          className="flex overflow-hidden rounded-xl border bg-card"
        >
          {STEPS.map((item, index) => {
            const number = (index + 1) as Step
            const done = number < step
            return (
              <button
                key={item.title}
                type="button"
                disabled={number > step}
                aria-current={number === step ? 'step' : undefined}
                onClick={() => setStep(number)}
                className={cn(
                  'flex min-w-0 flex-1 items-center gap-3 px-4 py-3.5 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset enabled:hover:bg-foreground/[0.03] disabled:cursor-default',
                  index > 0 && 'border-l',
                )}
              >
                <StepMark number={number} done={done} current={number === step} />
                <span className="hidden min-w-0 sm:block">
                  <span
                    className={cn(
                      'block text-sm',
                      number === step ? 'font-semibold' : 'font-medium',
                      number > step && 'text-muted-foreground',
                    )}
                  >
                    {item.title}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    {done && summaries[index] ? summaries[index] : item.hint}
                  </span>
                </span>
              </button>
            )
          })}
        </nav>

        {step === 1 ? (
          <>
            <Heading
              title="L’essentiel"
              description="Trois informations suffisent pour démarrer. Tout se modifie ensuite."
            />
            <ProjectEssentials
              value={essentials}
              onChange={change}
              code={code}
              clients={clients}
              errors={errors}
            />
          </>
        ) : step === 2 ? (
          <>
            <Heading
              title="Les phases du projet"
              description="Glissez pour réordonner, cliquez sur un nom pour le modifier. Vous pourrez tout changer plus tard."
            />
            <div className="grid items-start gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2.5 px-0.5 text-[11px] font-semibold tracking-[0.06em] text-subtle uppercase">
                  Modèle
                </legend>
                {templates.map((template) => (
                  <label
                    key={template.id}
                    className={cn(
                      'flex cursor-pointer items-center gap-3 rounded-xl border bg-card px-3.5 py-3 transition-colors duration-(--duration-fast) hover:bg-secondary has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50',
                      templateId === template.id && 'border-info bg-info/10 hover:bg-info/10',
                    )}
                  >
                    <input
                      type="radio"
                      name="template"
                      value={template.id}
                      checked={templateId === template.id}
                      onChange={() => {
                        setTemplateId(template.id)
                        setPhases(withKeys(template.phases))
                      }}
                      className="size-4 flex-none accent-info"
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{template.name}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {template.phases.length === 0
                          ? 'Vous créez vos phases'
                          : `${template.phases.length} phase${template.phases.length > 1 ? 's' : ''}${template.id === COPY ? ' · avec son équipe' : ''}`}
                      </span>
                    </span>
                  </label>
                ))}
                <p className="mt-1.5 flex items-center gap-2 px-0.5 text-[13px] text-muted-foreground">
                  Importer depuis Notion, Trello ou un CSV
                  <SoonTag className="ml-0" />
                </p>
              </fieldset>

              <div className="flex min-w-0 flex-col gap-4">
                <PhaseListEditor
                  phases={phases}
                  dates={dates}
                  focusKey={lastAdded}
                  onChange={(next) => {
                    const added = next.find((p) => !phases.some((q) => q.key === p.key))
                    setLastAdded(added?.key)
                    setPhases(next)
                  }}
                />
                {dates && phases.length > 0 ? (
                  <PhaseCalendar
                    phases={phases.map((phase, index) => ({
                      name: phase.name,
                      startDate: dates[index]?.startDate ?? '',
                      endDate: dates[index]?.endDate ?? '',
                    }))}
                    projectEnd={essentials.endDate || null}
                  />
                ) : phases.length > 0 ? (
                  <p className="text-[13px] text-muted-foreground">
                    Indiquez une date de début à l’étape 1 pour dater les phases.
                  </p>
                ) : null}
                <section aria-label="Modules optionnels" className="grid gap-3 sm:grid-cols-2">
                  <ModuleCard
                    title="Budget"
                    description="Enveloppe par phase, suivi avec Pennylane"
                  />
                  <ModuleCard
                    title="Achats"
                    description="Demandes, seuils de validation, réception"
                  />
                </section>
              </div>
            </div>
          </>
        ) : (
          <>
            <Heading
              title="Les personnes"
              description="Qui travaille sur le projet, et qui valide quoi."
            />
            <ProjectPeople
              organizationId={me.organization?.id ?? ''}
              meId={me.user.id}
              roles={roles}
              onChange={(next) => {
                setRoles(next)
                setErrors({})
              }}
              phases={phases.map((phase, index) => ({
                key: phase.key,
                name: phase.name.trim() || `Phase ${index + 1}`,
                approverIds: phase.approverIds,
              }))}
              onApproversChange={(key, approverIds) =>
                setPhases((current) =>
                  current.map((phase) => (phase.key === key ? { ...phase, approverIds } : phase)),
                )
              }
            />
            <FormMessage>
              {errors.roles ?? (create.error ? errorMessage(create.error) : null)}
            </FormMessage>
          </>
        )}
      </div>

      <footer className="sticky bottom-0 border-t bg-panel px-4 py-3.5 sm:px-10">
        <div className="mx-auto flex max-w-[1000px] items-center gap-3">
          {step > 1 ? (
            <Button type="button" variant="outline" onClick={() => setStep((step - 1) as Step)}>
              <ArrowLeft aria-hidden />
              Retour
            </Button>
          ) : null}
          <span className="ml-auto text-[13px] text-muted-foreground">
            {step < 3 ? `Étape ${step} sur 3` : 'Tout reste modifiable après la création'}
          </span>
          <Button type="submit" size="lg" disabled={create.isPending}>
            {step < 3 ? 'Continuer' : create.isPending ? 'Création…' : 'Créer le projet'}
          </Button>
        </div>
      </footer>
    </form>
  )
}

function StepMark({ number, done, current }: { number: number; done: boolean; current: boolean }) {
  if (done) {
    return (
      <span className="flex size-[22px] flex-none items-center justify-center rounded-full bg-success text-background">
        <Check aria-hidden className="size-3.5" strokeWidth={3} />
        <span className="sr-only">Étape {number}, terminée :</span>
      </span>
    )
  }
  return (
    <span
      className={cn(
        'num flex size-[22px] flex-none items-center justify-center rounded-full text-xs font-semibold',
        current
          ? 'bg-foreground text-background'
          : 'border-[1.5px] border-input text-muted-foreground',
      )}
    >
      {number}
    </span>
  )
}

function Heading({ title, description }: { title: string; description: string }) {
  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-[-0.02em]">{title}</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>
    </div>
  )
}

/** Optional module of the project; budget and purchases come with v0.4. */
function ModuleCard({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border bg-card px-4 py-3.5">
      <div className="flex-1">
        <div className="flex items-center gap-2 text-sm font-medium">
          {title}
          <SoonTag className="ml-0" />
        </div>
        <div className="mt-0.5 text-xs text-muted-foreground">{description}</div>
      </div>
      <Switch disabled aria-label={`Activer : ${title} (bientôt)`} />
    </div>
  )
}
