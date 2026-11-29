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
import { useMatch, useNavigate } from '@tanstack/react-router'
import { CalendarRange, LogOut, Pencil, Plus } from 'lucide-react'
import { useNewProject } from '#lib/new-project'
import { ProjectIcon } from '#components/project-icon'
import {
  GearIcon,
  HomeIcon,
  PersonIcon,
  ShieldIcon,
  SidebarIcon,
  TrashIcon,
} from '#components/icons'
import { projectsQuery } from '#lib/projects'
import type { Me } from '#lib/session'

/**
 * Ctrl K palette. For now it reaches the existing pages and actions; tasks,
 * documents and people will be searchable once they exist.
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
  const { data: projects = [] } = useQuery({ ...projectsQuery, enabled: open })
  // On a project page: its edit panels (the page only opens them for those who may edit).
  const current = useMatch({ from: '/_app/projets/$projectId', shouldThrow: false })
  const currentProject = current
    ? projects.find((project) => project.id === current.params.projectId)
    : undefined
  const canEditCurrent = currentProject?.myRole === 'project_manager' || me.role === 'admin'
  const run = (action: () => void) => () => {
    onOpenChange(false)
    action()
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Palette de commandes"
      description="Aller à une page ou lancer une action"
      showCloseButton={false}
    >
      {/* base-nova: CommandDialog does not provide the Command root itself. */}
      <Command>
        <CommandInput placeholder="Rechercher une page ou une action…" />
        <CommandList>
          <CommandEmpty>
            Aucun résultat. La recherche dans les tâches, documents et personnes arrivera avec eux.
          </CommandEmpty>
          <CommandGroup heading="Aller à">
            <CommandItem onSelect={run(() => navigate({ to: '/' }))}>
              <HomeIcon />
              Ce qui m’attend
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
                    <ProjectIcon icon={project.icon} />
                    {project.name}
                    {project.client ? (
                      <span className="text-muted-foreground">{project.client}</span>
                    ) : null}
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          ) : null}
          {currentProject && canEditCurrent ? (
            <>
              <CommandSeparator />
              <CommandGroup heading={currentProject.name}>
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
              </CommandGroup>
            </>
          ) : null}
          <CommandSeparator />
          <CommandGroup heading="Actions">
            <CommandItem keywords={['créer', 'projet']} onSelect={run(openNewProject)}>
              <Plus />
              Nouveau projet
            </CommandItem>
            <CommandItem onSelect={run(onToggleSidebar)}>
              <SidebarIcon />
              {sidebarOpen ? 'Replier le menu' : 'Afficher le menu'}
              <CommandShortcut>Ctrl B</CommandShortcut>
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
