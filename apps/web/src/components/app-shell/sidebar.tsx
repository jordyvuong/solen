import { shortcutLabel } from '#lib/shortcuts'
import { Button } from '@repo/ui/components/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@repo/ui/components/context-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@repo/ui/components/tooltip'
import { cn } from '@repo/ui/lib/utils'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { Plus, Sparkles, X } from 'lucide-react'
import { toast } from 'sonner'
import { Fragment, type ReactElement, type ReactNode } from 'react'
import {
  ApprovalIcon,
  BellIcon,
  BudgetIcon,
  CalendarIcon,
  FilesFolderIcon,
  GitHubIcon,
  HelpIcon,
  HomeIcon,
  MinutesIcon,
  OverviewIcon,
  PennylaneIcon,
  PersonIcon,
  SidebarIcon,
  SlackIcon,
  SpecIcon,
  TasksDoneIcon,
  TrashIcon,
  UpdateIcon,
} from '#components/icons'
import { Logo } from '#components/logo'
import { useNewProject } from '#lib/new-project'
import { markNotesSeen, updatesQuery, useUnreadVersion, useWhatsNew } from '#lib/updates'
import { ProjectMark } from '#components/project-mark'
import { useTrashProject } from '#components/trash-project'
import { projectQuery, projectsQuery, type ProjectSummary } from '#lib/projects'
import { assignedTasksQuery, tasksQuery } from '#lib/tasks'
import type { Me } from '#lib/session'
import type { IconComponent } from './soon'
import { UserMenu } from './user-menu'

const memberCount = (count: number) => `${count} membre${count > 1 ? 's' : ''}`

/**
 * Single side menu (DESIGN.md): organization on top,
 * navigation and projects, profile with help and notifications at the bottom.
 * 240 px wide, or a column of icons when collapsed (Ctrl B).
 */
export function Sidebar({
  me,
  collapsed = false,
  onToggle,
  onNavigate,
  onSignOut,
}: {
  me: Me
  collapsed?: boolean
  /** Desktop: collapses or expands the menu. */
  onToggle?: () => void
  /** Mobile: closes the side sheet after a choice. */
  onNavigate?: () => void
  onSignOut: () => void
}) {
  const openNewProject = useNewProject()
  const { data: mine } = useQuery(assignedTasksQuery)
  const myOpenTasks = mine?.tasks.length
  const newProject = () => {
    onNavigate?.()
    openNewProject()
  }
  const toggle = onToggle ? (
    <Hint
      label={`${collapsed ? 'Afficher le menu' : 'Replier le menu'} · ${shortcutLabel(['Mod', 'B'])}`}
    >
      <Button
        variant="ghost"
        size="icon"
        onClick={onToggle}
        aria-label={collapsed ? 'Afficher le menu' : 'Replier le menu'}
        aria-keyshortcuts="Control+B"
        className="size-8 flex-none text-muted-foreground hover:text-foreground [&_svg]:size-[18px]"
      >
        <SidebarIcon />
      </Button>
    </Hint>
  ) : null

  return (
    <nav
      aria-label="Navigation principale"
      className={cn('flex h-full flex-col pt-1.5 pb-1', collapsed ? 'items-center px-2' : 'px-0')}
    >
      {collapsed ? (
        <div className="flex flex-col items-center gap-2 pb-3.5">
          <Logo size={32} />
          <span className="sr-only">{me.organization?.name}</span>
          {toggle}
        </div>
      ) : (
        <div className="flex items-center gap-2 px-0.5 pb-3.5">
          <div className="flex min-w-0 flex-1 items-center gap-2.5 px-2 py-1.5">
            <Logo size={32} />
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-semibold">{me.organization?.name ?? 'Solen'}</p>
              {me.organization ? (
                <p className="truncate text-xs text-muted-foreground">
                  {memberCount(me.organization.memberCount)}
                </p>
              ) : null}
            </div>
          </div>
          {toggle}
        </div>
      )}

      {collapsed ? (
        <Hint label="Nouveau projet">
          <Button variant="outline" size="icon" className="mb-3.5" onClick={newProject}>
            <Plus aria-hidden />
            <span className="sr-only">Nouveau projet</span>
          </Button>
        </Hint>
      ) : (
        <Button
          variant="outline"
          className="mb-3.5 h-10 justify-start gap-2 text-sm"
          onClick={newProject}
        >
          <Plus aria-hidden />
          Nouveau projet
        </Button>
      )}

      <Group collapsed={collapsed}>
        <Item
          collapsed={collapsed}
          icon={HomeIcon}
          label="Ce qui m’attend"
          to="/"
          onNavigate={onNavigate}
        />
        <Item
          collapsed={collapsed}
          icon={PersonIcon}
          label="Mes tâches"
          to="/mes-taches"
          count={myOpenTasks}
          onNavigate={onNavigate}
        />
        <Item collapsed={collapsed} icon={ApprovalIcon} label="Validations" />
        <Item
          collapsed={collapsed}
          icon={CalendarIcon}
          label="Calendrier"
          to="/calendrier"
          onNavigate={onNavigate}
        />
      </Group>

      {collapsed ? null : (
        <>
          <Label>Projets</Label>
          <ProjectList me={me} onNavigate={onNavigate} onCreate={newProject} />
        </>
      )}

      <div className="min-h-5 flex-1" />

      <Group collapsed={collapsed}>
        <Item
          collapsed={collapsed}
          icon={TrashIcon}
          label="Corbeille"
          to="/projets/corbeille"
          onNavigate={onNavigate}
        />
      </Group>

      {collapsed ? null : <Label>Mes comptes liés</Label>}
      <Group collapsed={collapsed}>
        <Item collapsed={collapsed} icon={SlackIcon} label="Slack" />
        <Item collapsed={collapsed} icon={GitHubIcon} label="GitHub" />
        <Item collapsed={collapsed} icon={PennylaneIcon} label="Pennylane" />
      </Group>

      <Updates me={me} collapsed={collapsed} onNavigate={onNavigate} />

      <div
        className={cn(
          'mt-3 flex gap-1 border-t pt-3',
          collapsed ? 'w-full flex-col items-center' : 'items-center',
        )}
      >
        <div className={collapsed ? '' : 'min-w-0 flex-1'}>
          <UserMenu me={me} onSignOut={onSignOut} compact={collapsed} />
        </div>
        <IconSoon icon={HelpIcon} label="Aide" />
        <IconSoon icon={BellIcon} label="Notifications" />
      </div>
    </nav>
  )
}

/**
 * Above the profile, only when there is something to say: a version to install (for
 * administrators) and the notes of the one just installed (ADR 0011).
 */
function Updates({
  me,
  collapsed,
  onNavigate,
}: {
  me: Me
  collapsed: boolean
  onNavigate?: () => void
}) {
  const { data } = useQuery(updatesQuery)
  const unread = useUnreadVersion(me)
  const openWhatsNew = useWhatsNew()
  const latest = data?.check?.newer[0]
  if (!latest && !unread) return null

  const layout = collapsed ? itemIcon : itemWide
  const look =
    'text-foreground-2 outline-none hover:bg-foreground/5 focus-visible:ring-[3px] focus-visible:ring-ring/18'

  const available = latest ? (
    <Link to="/parametres/mises-a-jour" onClick={onNavigate} className={cn(itemBase, layout, look)}>
      <UpdateIcon className="text-info" />
      <span className={collapsed ? 'sr-only' : 'truncate'}>Solen {latest.version} disponible</span>
    </Link>
  ) : null

  const whatsNew = unread ? (
    <button
      type="button"
      onClick={() => {
        onNavigate?.()
        openWhatsNew()
      }}
      className={cn(itemBase, layout, look, 'text-left')}
    >
      <Sparkles aria-hidden />
      <span className={collapsed ? 'sr-only' : 'truncate'}>Quoi de neuf</span>
    </button>
  ) : null

  return (
    <div className={cn('mt-3 grid gap-px', collapsed && 'justify-items-center gap-1')}>
      {available && collapsed ? (
        <Hint label={`Solen ${latest?.version} disponible`}>{available}</Hint>
      ) : (
        available
      )}
      {whatsNew && collapsed ? <Hint label="Quoi de neuf">{whatsNew}</Hint> : null}
      {whatsNew && !collapsed ? (
        <div className="flex items-center gap-1">
          <div className="min-w-0 flex-1">{whatsNew}</div>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Masquer « Quoi de neuf »"
            className="flex-none text-muted-foreground"
            onClick={() => markNotesSeen(unread!)}
          >
            <X aria-hidden />
          </Button>
        </div>
      ) : null}
    </div>
  )
}

function Label({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'px-2.5 pt-[22px] pb-2 text-[11px] font-semibold tracking-[0.06em] text-subtle uppercase',
        className,
      )}
    >
      {children}
    </div>
  )
}

function Group({ collapsed, children }: { collapsed: boolean; children: ReactNode }) {
  return (
    <div className={cn('grid gap-px', collapsed && 'justify-items-center gap-1')}>{children}</div>
  )
}

function Hint({ label, children }: { label: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  )
}

/** Small icon button of the profile row (help, notifications), not built yet. */
function IconSoon({ icon: Icon, label }: { icon: IconComponent; label: string }) {
  return (
    <Hint label={`${label} · bientôt`}>
      <button
        type="button"
        aria-disabled="true"
        aria-label={`${label} (bientôt)`}
        className="flex size-[34px] flex-none cursor-default items-center justify-center rounded-[10px] text-[#8E8E97] opacity-60 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/18 [&_svg]:size-[18px]"
      >
        <Icon />
      </button>
    </Hint>
  )
}

/** The projects the user sees, most recently changed first; the first one is created from here. */
function ProjectList({
  me,
  onNavigate,
  onCreate,
}: {
  me: Me
  onNavigate?: () => void
  onCreate: () => void
}) {
  const { data: projects } = useQuery(projectsQuery)
  const trash = useTrashProject()
  // The project on screen (its page, its tasks…) opens its sub-menu.
  const { projectId: openId } = useParams({ strict: false })
  if (!projects) return null
  if (projects.length === 0) {
    return (
      <button
        type="button"
        onClick={onCreate}
        className="flex h-[34px] w-full items-center gap-3 rounded-lg border border-dashed px-2.5 text-sm text-muted-foreground outline-none hover:border-input hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/18"
      >
        <Plus aria-hidden className="size-4" />
        Créer un projet
      </button>
    )
  }
  return (
    <div className="grid gap-px">
      {projects.map((project) => (
        <Fragment key={project.id}>
          <ProjectItem
            project={project}
            open={project.id === openId}
            canEdit={project.myRole === 'project_manager' || me.role === 'admin'}
            onNavigate={onNavigate}
            onTrash={trash.ask}
          />
          {project.id === openId ? (
            <ProjectSubmenu projectId={project.id} onNavigate={onNavigate} />
          ) : null}
        </Fragment>
      ))}
      {trash.dialog}
    </div>
  )
}

/**
 * A project of the menu: a link, and a menu on right click (or the context menu
 * key) with what one does to a project from anywhere.
 */
function ProjectItem({
  project,
  open,
  canEdit,
  onNavigate,
  onTrash,
}: {
  project: ProjectSummary
  /** On screen: its sub-menu shows which part, the project itself is only emphasised. */
  open: boolean
  canEdit: boolean
  onNavigate?: () => void
  onTrash: (project: ProjectSummary) => void
}) {
  const navigate = useNavigate()
  const params = { projectId: project.id }
  const go = (search: { modifier: 'projet' | 'phases' }) => {
    onNavigate?.()
    void navigate({ to: '/projets/$projectId', params, search })
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={
          <Link
            to="/projets/$projectId"
            params={params}
            onClick={onNavigate}
            className={cn(
              itemBase,
              itemWide,
              'text-foreground-2 select-none hover:bg-foreground/5 aria-[current=page]:font-medium aria-[current=page]:text-foreground data-popup-open:bg-foreground/5',
              open ? 'font-medium text-foreground' : 'aria-[current=page]:bg-secondary',
            )}
          />
        }
      >
        <ProjectMark projectId={project.id} name={project.name} className="size-[22px]! -mx-0.5" />
        <span className="truncate">{project.name}</span>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-52">
        {canEdit ? (
          <>
            <ContextMenuGroup>
              <ContextMenuItem onClick={() => go({ modifier: 'projet' })}>
                Modifier le projet
              </ContextMenuItem>
              <ContextMenuItem onClick={() => go({ modifier: 'phases' })}>
                Modifier les phases
              </ContextMenuItem>
            </ContextMenuGroup>
            <ContextMenuSeparator />
          </>
        ) : null}
        <ContextMenuGroup>
          <ContextMenuItem
            onClick={() => {
              onNavigate?.()
              void navigate({
                to: '/projets/nouveau',
                search: { depart: 'copie', source: project.id },
              })
            }}
          >
            Dupliquer
          </ContextMenuItem>
          <ContextMenuItem
            onClick={() => {
              const url = `${window.location.origin}/projets/${project.id}`
              navigator.clipboard.writeText(url).then(
                () => toast.success('Lien copié'),
                () => toast.error('Le lien n’a pas pu être copié.'),
              )
            }}
          >
            Copier le lien
          </ContextMenuItem>
        </ContextMenuGroup>
        {canEdit ? (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem variant="destructive" onClick={() => onTrash(project)}>
              Mettre à la corbeille
            </ContextMenuItem>
          </>
        ) : null}
      </ContextMenuContent>
    </ContextMenu>
  )
}

// Relative: the sr-only text inside stays with its entry, not at the bottom of the page.
const subItem =
  'relative flex h-8 w-full items-center gap-3 rounded-lg px-2.5 text-sm [&_svg]:size-[18px] [&_svg]:shrink-0'

/**
 * The parts of the open project: overview, tasks with what is
 * left to do, then the modules to come. A module the project does not use
 * (budget) is not shown at all.
 */
function ProjectSubmenu({ projectId, onNavigate }: { projectId: string; onNavigate?: () => void }) {
  const { data: project } = useQuery(projectQuery(projectId))
  const { data: tasks } = useQuery(tasksQuery(projectId))
  const open = tasks?.filter((task) => task.status !== 'done').length
  const params = { projectId }
  const linkClass = cn(
    subItem,
    'text-foreground-2 hover:bg-foreground/5 aria-[current=page]:bg-secondary aria-[current=page]:font-medium aria-[current=page]:text-foreground',
  )
  const soon: { icon: IconComponent; label: string; shown?: boolean }[] = [
    { icon: BudgetIcon, label: 'Budget', shown: project?.modules.includes('budget') ?? false },
  ]
  return (
    <div
      role="group"
      aria-label={project ? `Parties de ${project.name}` : 'Parties du projet'}
      className="relative ml-[18px] flex flex-col gap-px pl-3.5"
    >
      <span aria-hidden className="absolute top-1 bottom-[18px] left-0 w-px bg-input" />
      <Link
        to="/projets/$projectId"
        params={params}
        activeOptions={{ exact: true, includeSearch: false }}
        onClick={onNavigate}
        className={linkClass}
      >
        <OverviewIcon />
        Vue d’ensemble
      </Link>
      <Link
        to="/projets/$projectId/taches"
        params={params}
        activeOptions={{ includeSearch: false }}
        onClick={onNavigate}
        aria-label={open ? `Tâches, ${open} à terminer` : 'Tâches'}
        className={linkClass}
      >
        <TasksDoneIcon />
        Tâches
        {open ? (
          <span aria-hidden className="num ml-auto text-xs font-normal text-muted-foreground">
            {open}
          </span>
        ) : null}
      </Link>
      <Link
        to="/projets/$projectId/fichiers"
        params={params}
        activeOptions={{ includeSearch: false }}
        onClick={onNavigate}
        className={linkClass}
      >
        <FilesFolderIcon />
        Fichiers
      </Link>
      {project?.myRole === 'guest' ? null : (
        <Link
          to="/projets/$projectId/cahier-des-charges"
          params={params}
          onClick={onNavigate}
          className={linkClass}
        >
          <SpecIcon />
          Cahier des charges
        </Link>
      )}
      {project?.myRole === 'guest' ? null : (
        <Link
          to="/projets/$projectId/comptes-rendus"
          params={params}
          activeOptions={{ includeSearch: false }}
          onClick={onNavigate}
          className={linkClass}
        >
          <MinutesIcon />
          Comptes rendus
        </Link>
      )}
      {soon
        .filter((entry) => entry.shown !== false)
        .map(({ icon: Icon, label }) => (
          <Hint key={label} label={`${label} · bientôt`}>
            <div
              aria-disabled="true"
              tabIndex={0}
              className={cn(
                subItem,
                'cursor-default text-muted-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/18',
              )}
            >
              <Icon className="opacity-60" />
              <span className="min-w-0 truncate">{label}</span>
              <span className="sr-only"> (bientôt)</span>
            </div>
          </Hint>
        ))}
    </div>
  )
}

const itemBase =
  'relative flex items-center rounded-lg text-sm [&_svg]:size-[18px] [&_svg]:shrink-0'
const itemWide = 'h-[34px] w-full gap-3 px-2.5'
const itemIcon = 'size-10 justify-center'

/** A menu entry: a link when its page exists, otherwise dimmed and marked "Bientôt". */
function Item({
  collapsed,
  icon: Icon,
  label,
  to,
  count,
  onNavigate,
}: {
  collapsed: boolean
  icon: IconComponent
  label: string
  to?: '/' | '/mes-taches' | '/calendrier' | '/projets/corbeille'
  /** Shown on the right ("Mes tâches" 5), and read with the label. */
  count?: number
  onNavigate?: () => void
}) {
  const layout = collapsed ? itemIcon : itemWide

  if (!to) {
    const soon = (
      <div
        aria-disabled="true"
        tabIndex={0}
        className={cn(
          itemBase,
          layout,
          'cursor-default text-muted-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/18',
        )}
      >
        <Icon className="opacity-60" />
        {collapsed ? <span className="sr-only">{label}</span> : label}
        <span className="sr-only"> (bientôt)</span>
      </div>
    )
    // Greyed, without a tag (the menu stays light); the tooltip says it is coming.
    return <Hint label={`${label} · bientôt`}>{soon}</Hint>
  }

  const link = (
    <Link
      to={to}
      onClick={onNavigate}
      activeOptions={{ exact: true }}
      aria-label={count ? `${label}, ${count}` : undefined}
      className={cn(
        itemBase,
        layout,
        'text-foreground-2 hover:bg-foreground/5 aria-[current=page]:bg-secondary aria-[current=page]:font-medium aria-[current=page]:text-foreground',
      )}
    >
      <Icon />
      {collapsed ? <span className="sr-only">{label}</span> : label}
      {count && !collapsed ? (
        <span aria-hidden className="num ml-auto text-xs text-muted-foreground">
          {count}
        </span>
      ) : null}
    </Link>
  )
  return collapsed ? <Hint label={label}>{link}</Hint> : link
}
