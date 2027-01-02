import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@repo/ui/components/command'
import { useQuery } from '@tanstack/react-query'
import { defaultFilter } from 'cmdk'
import { useState } from 'react'
import { exportProject } from '#lib/export'
import { shortcutLabel } from '#lib/shortcuts'
import { canEditDocuments, canEditTasks, isReadOnly, paletteTasks } from '@repo/core'
import { useNavigate, useParams, useRouterState } from '@tanstack/react-router'
import {
  CalendarDays,
  CalendarRange,
  Download,
  Flag,
  GitCompare,
  LogOut,
  MessageSquarePlus,
  Sparkles,
  PanelLeft,
  Pencil,
  Plus,
} from 'lucide-react'
import { useMediaQuery } from '#lib/media-query'
import { togglePlan } from '#lib/plan-visibility'
import { useNewProject } from '#lib/new-project'
import { useWhatsNew } from '#lib/updates'
import { ProjectMark } from '#components/project-mark'
import {
  BackupIcon,
  CalendarIcon,
  FilesFolderIcon,
  GearIcon,
  HomeIcon,
  PeopleIcon,
  PersonIcon,
  PlugIcon,
  ShieldIcon,
  SidebarIcon,
  SpecIcon,
  StorageIcon,
  TrashIcon,
  UpdateIcon,
} from '#components/icons'
import { projectsQuery } from '#lib/projects'
import { assignedTasksQuery, tasksQuery } from '#lib/tasks'
import { StatusMark } from '#components/status-mark'
import type { Me } from '#lib/session'

/** What a search reads of a task; unique, as a key is within an organisation. */
const taskValue = (task: { key: string; title: string }) => `${task.key} ${task.title}`

/**
 * Ctrl K palette: the pages, the projects, the tasks (the user's own, and those
 * of the project on screen) and the actions. Documents and people come later.
 */
export function CommandPalette({
  me,
  open,
  onOpenChange,
  sidebarOpen,
  onToggleSidebar,
  onSignOut,
}: {
  me: Me
  open: boolean
  onOpenChange: (open: boolean) => void
  sidebarOpen: boolean
  onToggleSidebar: () => void
  onSignOut: () => void
}) {
  const navigate = useNavigate()
  const openNewProject = useNewProject()
  const openWhatsNew = useWhatsNew()
  const { data: projects = [] } = useQuery({ ...projectsQuery, enabled: open })
  // Tasks: the user's own across projects, and every task of the project on screen.
  const { projectId: shownProjectId } = useParams({ strict: false })
  const { data: mine } = useQuery({ ...assignedTasksQuery, enabled: open })
  const { data: shownTasks = [] } = useQuery({
    ...tasksQuery(shownProjectId ?? ''),
    enabled: open && Boolean(shownProjectId),
  })
  const shownProject = projects.find((project) => project.id === shownProjectId)
  const taskItems = [
    ...(shownProject
      ? shownTasks
          .filter((task) => !task.id.startsWith('pending-'))
          .map((task) => ({
            ...task,
            projectId: shownProject.id,
            projectName: shownProject.name,
            mine: task.assigneeId === me.user.id,
          }))
      : []),
    ...(mine?.tasks ?? [])
      .filter((task) => task.projectId !== shownProjectId)
      .map((task) => ({ ...task, mine: true })),
  ]
  // Controlled, to pick the tasks to list: a project can hold hundreds.
  const [search, setSearch] = useState('')
  const tasks = paletteTasks(taskItems, search, (task, typed) =>
    defaultFilter(taskValue(task), typed, [task.projectName]),
  )
  const canCreateTask =
    shownProject &&
    canEditTasks({ orgRole: me.role ?? 'member', projectRole: shownProject.myRole }) &&
    !isReadOnly(shownProject.status)
  const canPlanMeeting =
    shownProject &&
    canEditDocuments({ orgRole: me.role ?? 'member', projectRole: shownProject.myRole }) &&
    !isReadOnly(shownProject.status)
  // On any page of a project (not only its overview): its parts, and, for whoever may edit
  // it, its edit panels (the overview only opens them for those who may).
  const currentProject = shownProject
  // The Plan only folds when it has a column of its own.
  const roomForPlan = useMediaQuery('(min-width: 1536px)')
  const onSpec = useRouterState({
    select: (state) => state.location.pathname.endsWith('/cahier-des-charges'),
  })
  const canEditCurrent = currentProject?.myRole === 'project_manager' || me.role === 'admin'
  const change = (next: boolean) => {
    if (!next) setSearch('')
    onOpenChange(next)
  }
  const run = (action: () => void) => () => {
    change(false)
    action()
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={change}
      title="Palette de commandes"
      description="Aller à une page ou lancer une action"
      showCloseButton={false}
    >
      {/* base-nova: CommandDialog does not provide the Command root itself. */}
      <Command>
        <CommandInput
          placeholder="Rechercher une page ou une action…"
          value={search}
          onValueChange={setSearch}
        />
        <CommandList>
          <CommandEmpty>
            Aucun résultat. La recherche dans les documents et les personnes arrivera avec eux.
          </CommandEmpty>
          <CommandGroup heading="Aller à">
            <CommandItem onSelect={run(() => navigate({ to: '/' }))}>
              <HomeIcon />
              Ce qui m’attend
            </CommandItem>
            <CommandItem
              keywords={['assignées', 'à moi']}
              onSelect={run(() => navigate({ to: '/mes-taches' }))}
            >
              <PersonIcon />
              Mes tâches
            </CommandItem>
            <CommandItem
              keywords={['réunions', 'échéances', 'planning', 'agenda']}
              onSelect={run(() => navigate({ to: '/calendrier' }))}
            >
              <CalendarIcon />
              Calendrier
            </CommandItem>
            <CommandItem onSelect={run(() => navigate({ to: '/compte' }))}>
              <PersonIcon />
              Mon compte
            </CommandItem>
            <CommandItem
              keywords={['2fa', 'double authentification', 'mot de passe']}
              onSelect={run(() => navigate({ to: '/compte/securite' }))}
            >
              <ShieldIcon />
              Sécurité du compte
            </CommandItem>
            <CommandItem
              keywords={['supprimés', 'restaurer', 'projets']}
              onSelect={run(() => navigate({ to: '/projets/corbeille' }))}
            >
              <TrashIcon />
              Corbeille
            </CommandItem>
            {me.role === 'admin' ? (
              <CommandItem
                keywords={['organisation', 'domaines', 'sécurité']}
                onSelect={run(() => navigate({ to: '/parametres' }))}
              >
                <GearIcon />
                Paramètres de l’organisation
              </CommandItem>
            ) : null}
            {me.role === 'admin' ? (
              <CommandItem
                keywords={['fichiers', 'disque', 'S3', 'WebDAV', 'serveur', 'espace']}
                onSelect={run(() => navigate({ to: '/parametres/stockage' }))}
              >
                <StorageIcon />
                Stockage des fichiers
              </CommandItem>
            ) : null}
            {me.role === 'admin' ? (
              <CommandItem
                keywords={['intégrations', 'Slack', 'canaux']}
                onSelect={run(() => navigate({ to: '/parametres/connecteurs' }))}
              >
                <PlugIcon />
                Connecteurs
              </CommandItem>
            ) : null}
            {me.role === 'admin' ? (
              <CommandItem
                keywords={['version', 'mettre à jour', 'serveur', 'docker']}
                onSelect={run(() => navigate({ to: '/parametres/mises-a-jour' }))}
              >
                <UpdateIcon />
                Mises à jour
              </CommandItem>
            ) : null}
            {me.role === 'admin' ? (
              <CommandItem
                keywords={['backup', 'restaurer', 'serveur', 'SFTP']}
                onSelect={run(() => navigate({ to: '/parametres/sauvegardes' }))}
              >
                <BackupIcon />
                Sauvegardes
              </CommandItem>
            ) : null}
            {me.role === 'admin' ? (
              <CommandItem
                keywords={['membres', 'inviter', 'équipe', 'rôles']}
                onSelect={run(() =>
                  navigate({ to: '/parametres/membres', search: { inviter: true } }),
                )}
              >
                <PeopleIcon />
                Inviter des personnes
              </CommandItem>
            ) : null}
          </CommandGroup>
          {projects.length > 0 ? (
            <>
              <CommandSeparator />
              <CommandGroup heading="Projets">
                {projects.map((project) => (
                  <CommandItem
                    key={project.id}
                    value={`projet ${project.id}`}
                    keywords={[project.name, project.code, project.client ?? '']}
                    onSelect={run(() =>
                      navigate({ to: '/projets/$projectId', params: { projectId: project.id } }),
                    )}
                  >
                    <ProjectMark projectId={project.id} name={project.name} />
                    {project.name}
                    {project.client ? (
                      <span className="text-muted-foreground">{project.client}</span>
                    ) : null}
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          ) : null}
          {tasks.shown.length > 0 ? (
            <>
              <CommandSeparator />
              {/* The count sits in the heading: cmdk moves the items past any other line. */}
              <CommandGroup
                // cmdk moves the items of a search: a fresh group keeps our order without one.
                key={search.trim() ? 'found' : 'idle'}
                heading={
                  <span className="flex justify-between gap-2">
                    Tâches
                    {tasks.hidden > 0 ? (
                      <span className="num font-normal">
                        {tasks.shown.length} sur {tasks.shown.length + tasks.hidden}
                      </span>
                    ) : null}
                  </span>
                }
              >
                {tasks.shown.map((task) => (
                  <CommandItem
                    key={task.id}
                    value={taskValue(task)}
                    keywords={[task.projectName]}
                    onSelect={run(() =>
                      navigate({
                        to: '/projets/$projectId/taches',
                        params: { projectId: task.projectId },
                        search: { tache: task.key },
                      }),
                    )}
                  >
                    <StatusMark status={task.status} />
                    <span className="num shrink-0 whitespace-nowrap text-muted-foreground">
                      {task.key}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{task.title}</span>
                    {task.projectId !== shownProjectId ? (
                      <span className="max-w-1/3 truncate text-xs text-muted-foreground">
                        {task.projectName}
                      </span>
                    ) : null}
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          ) : null}
          {currentProject ? (
            <>
              <CommandSeparator />
              <CommandGroup heading={currentProject.name}>
                {canEditCurrent ? (
                  <>
                    <CommandItem
                      keywords={['renommer', 'client', 'dates', 'code', 'icône']}
                      onSelect={run(() =>
                        navigate({
                          to: '/projets/$projectId',
                          params: { projectId: currentProject.id },
                          search: { modifier: 'projet' },
                        }),
                      )}
                    >
                      <Pencil />
                      Modifier le projet
                    </CommandItem>
                    <CommandItem
                      keywords={['étapes', 'calendrier', 'responsable']}
                      onSelect={run(() =>
                        navigate({
                          to: '/projets/$projectId',
                          params: { projectId: currentProject.id },
                          search: { modifier: 'phases' },
                        }),
                      )}
                    >
                      <CalendarRange />
                      Modifier les phases
                    </CommandItem>
                    <CommandItem
                      keywords={['télécharger', 'archive', 'zip', 'sauvegarde']}
                      onSelect={run(() => exportProject(currentProject.id))}
                    >
                      <Download />
                      Exporter le projet
                    </CommandItem>
                  </>
                ) : null}
                <CommandItem
                  keywords={['tâches', 'échéances', 'planning', 'semaine', 'mois', 'agenda']}
                  onSelect={run(() =>
                    navigate({
                      to: '/projets/$projectId/taches',
                      params: { projectId: currentProject.id },
                      search: { vue: 'calendrier' },
                    }),
                  )}
                >
                  <CalendarDays />
                  Calendrier des tâches
                </CommandItem>
                <CommandItem
                  keywords={['fichiers', 'déposer', 'documents', 'livrables', 'factures']}
                  onSelect={run(() =>
                    navigate({
                      to: '/projets/$projectId/fichiers',
                      params: { projectId: currentProject.id },
                    }),
                  )}
                >
                  <FilesFolderIcon />
                  Fichiers du projet
                </CommandItem>
                {currentProject.myRole === 'guest' ? null : (
                  <CommandItem
                    keywords={['cahier', 'charges', 'spécification', 'exigences', 'document']}
                    onSelect={run(() =>
                      navigate({
                        to: '/projets/$projectId/cahier-des-charges',
                        params: { projectId: currentProject.id },
                      }),
                    )}
                  >
                    <SpecIcon />
                    Cahier des charges
                  </CommandItem>
                )}
                {currentProject.myRole === 'guest' ? null : (
                  <CommandItem
                    keywords={[
                      'cahier',
                      'charges',
                      'version',
                      'différences',
                      'changements',
                      'diff',
                    ]}
                    onSelect={run(() =>
                      navigate({
                        to: '/projets/$projectId/cahier-des-charges',
                        params: { projectId: currentProject.id },
                        search: { comparer: 'derniere' },
                      }),
                    )}
                  >
                    <GitCompare />
                    Comparer le cahier des charges à la dernière version
                  </CommandItem>
                )}
                {currentProject.myRole === 'guest' ? null : (
                  <CommandItem
                    keywords={['cahier', 'charges', 'commentaire', 'commenter', 'discussion']}
                    onSelect={run(() =>
                      navigate({
                        to: '/projets/$projectId/cahier-des-charges',
                        params: { projectId: currentProject.id },
                        search: { commenter: true },
                      }),
                    )}
                  >
                    <MessageSquarePlus />
                    Commenter le cahier des charges
                  </CommandItem>
                )}
                {currentProject.myRole === 'guest' ? null : (
                  <CommandItem
                    keywords={['décisions', 'décidé', 'réunions', 'comptes rendus', 'historique']}
                    onSelect={run(() =>
                      navigate({
                        to: '/projets/$projectId/decisions',
                        params: { projectId: currentProject.id },
                      }),
                    )}
                  >
                    <Flag />
                    Décisions du projet
                  </CommandItem>
                )}
                {onSpec && roomForPlan ? (
                  <CommandItem
                    keywords={['plan', 'titres', 'sommaire', 'afficher', 'masquer', 'cacher']}
                    onSelect={run(togglePlan)}
                  >
                    <PanelLeft />
                    Afficher ou masquer le plan
                    <CommandShortcut>P</CommandShortcut>
                  </CommandItem>
                ) : null}
              </CommandGroup>
            </>
          ) : null}
          <CommandSeparator />
          <CommandGroup heading="Actions">
            {canCreateTask ? (
              <CommandItem
                keywords={['créer', 'tâche']}
                onSelect={run(() =>
                  navigate({
                    to: '/projets/$projectId/taches',
                    params: { projectId: shownProject.id },
                    search: { nouvelle: true },
                  }),
                )}
              >
                <Plus />
                Nouvelle tâche
                <CommandShortcut>T</CommandShortcut>
              </CommandItem>
            ) : null}
            {canPlanMeeting ? (
              <CommandItem
                keywords={['créer', 'réunion', 'compte rendu']}
                onSelect={run(() =>
                  navigate({
                    to: '/projets/$projectId/comptes-rendus',
                    params: { projectId: shownProject.id },
                    search: { nouvelle: true },
                  }),
                )}
              >
                <Plus />
                Nouvelle réunion
                <CommandShortcut>N</CommandShortcut>
              </CommandItem>
            ) : null}
            <CommandItem keywords={['créer', 'projet']} onSelect={run(openNewProject)}>
              <Plus />
              Nouveau projet
            </CommandItem>
            <CommandItem onSelect={run(onToggleSidebar)}>
              <SidebarIcon />
              {sidebarOpen ? 'Replier le menu' : 'Afficher le menu'}
              <CommandShortcut>{shortcutLabel(['Mod', 'B'])}</CommandShortcut>
            </CommandItem>
            <CommandItem
              keywords={['nouveautés', 'version', 'notes', 'changelog']}
              onSelect={run(openWhatsNew)}
            >
              <Sparkles />
              Quoi de neuf
            </CommandItem>
            <CommandItem onSelect={run(onSignOut)}>
              <LogOut />
              Se déconnecter
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
