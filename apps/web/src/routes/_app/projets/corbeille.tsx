import { TRASH_RETENTION_DAYS } from '@repo/core'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@repo/ui/components/alert-dialog'
import { Button } from '@repo/ui/components/button'
import { Checkbox } from '@repo/ui/components/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@repo/ui/components/empty'
import { Input } from '@repo/ui/components/input'
import { cn } from '@repo/ui/lib/utils'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ChevronDown, Folder, Info, ListChecks, MoreHorizontal, Search, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { SoonTag } from '#components/app-shell/soon'
import { TrashIcon } from '#components/icons'
import { FileIcon } from '#components/project-files'
import { ProjectIcon } from '#components/project-icon'
import { Shortcut } from '#components/shortcut'
import { api } from '#lib/api'
import { formatSize } from '#lib/files'
import { errorMessage } from '#lib/messages'
import { PROJECTS_KEY } from '#lib/projects'
import { shortcutAria } from '#lib/shortcuts'
import {
  deletedWhen,
  GROUP_LABELS,
  itemKey,
  restoreItem,
  timeLeft,
  trashGroup,
  trashQuery,
  TYPE_LABELS,
  type Trash,
  type TrashItem,
} from '#lib/trash'

/** "fichiers" covers files and folders; documents come later. */
const FILTERS = [
  { value: undefined, label: 'Tout' },
  { value: 'taches', label: 'Tâches' },
  { value: 'documents', label: 'Documents', soon: true },
  { value: 'fichiers', label: 'Fichiers' },
  { value: 'projets', label: 'Projets' },
] as const
type Filter = 'taches' | 'fichiers' | 'projets'

interface TrashSearch {
  type?: Filter
  projet?: string
  q?: string
}

const matches = (item: TrashItem, filter: Filter | undefined) =>
  !filter ||
  (filter === 'taches' && item.type === 'task') ||
  (filter === 'fichiers' && (item.type === 'file' || item.type === 'folder')) ||
  (filter === 'projets' && item.type === 'project')

const API_TYPE = { taches: 'task', fichiers: 'file', projets: 'project' } as const

export const Route = createFileRoute('/_app/projets/corbeille')({
  staticData: { title: 'Corbeille' },
  validateSearch: (search: Record<string, unknown>): TrashSearch => ({
    ...(search.type === 'taches' || search.type === 'fichiers' || search.type === 'projets'
      ? { type: search.type }
      : {}),
    ...(typeof search.projet === 'string' && search.projet ? { projet: search.projet } : {}),
    ...(typeof search.q === 'string' && search.q ? { q: search.q } : {}),
  }),
  head: () => ({ meta: [{ title: 'Corbeille · Ariane' }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(trashQuery),
  component: TrashPage,
})

function typing(target: EventTarget | null) {
  const element = target as HTMLElement | null
  return Boolean(
    element?.closest(
      'input:not([type=checkbox]), textarea, [contenteditable="true"], [role="dialog"]:not([data-closed]), [role="alertdialog"], [role="menu"]',
    ),
  )
}

/**
 * One trash for everything the user may restore (mockup "Corbeille"): grouped by
 * day, filtered by type and project, several items at once with the bar at the
 * bottom. Restoring puts an item back; deleting for good cannot be undone and is
 * logged with who did it.
 */
function TrashPage() {
  const { me } = Route.useRouteContext()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const queryClient = useQueryClient()
  const { data } = useQuery(trashQuery)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [confirm, setConfirm] = useState<{ items: TrashItem[]; all: boolean } | null>(null)
  const anchor = useRef<string | null>(null)

  const all = data?.items ?? []
  const query = search.q?.toLocaleLowerCase('fr') ?? ''
  const visible = all.filter(
    (item) =>
      matches(item, search.type) &&
      (!search.projet || item.projectId === search.projet) &&
      (!query ||
        item.name.toLocaleLowerCase('fr').includes(query) ||
        item.key?.toLocaleLowerCase('fr').includes(query)),
  )
  const projects = new Map((data?.projects ?? []).map((p) => [p.id, p]))
  const chosen = visible.filter((item) => selected.has(itemKey(item)))
  const filtered = Boolean(search.type || search.projet || search.q)

  const groups = { today: [] as TrashItem[], week: [] as TrashItem[], older: [] as TrashItem[] }
  for (const item of visible) groups[trashGroup(item.deletedAt)].push(item)
  const order = [...groups.today, ...groups.week, ...groups.older]

  /** Takes items out of the list at once; puts them back if the server refuses. */
  function optimistic(keys: Set<string>) {
    const previous = queryClient.getQueryData(trashQuery.queryKey)
    queryClient.setQueryData(trashQuery.queryKey, (current: Trash | undefined) =>
      current ? { ...current, items: current.items.filter((i) => !keys.has(itemKey(i))) } : current,
    )
    setSelected((current) => new Set([...current].filter((key) => !keys.has(key))))
    return previous
  }

  const restore = useMutation({
    mutationFn: async (items: TrashItem[]) => {
      const failed: unknown[] = []
      // One at a time: each restoration takes its project's lock.
      for (const item of items)
        await restoreItem(item).catch((error: unknown) => failed.push(error))
      if (failed.length > 0) throw failed[0]
    },
    onMutate: async (items) => {
      await queryClient.cancelQueries({ queryKey: trashQuery.queryKey })
      return { previous: optimistic(new Set(items.map(itemKey))) }
    },
    onSuccess: (_result, items) =>
      toast.success(
        items.length === 1
          ? `« ${items[0]!.name} » est de retour à sa place.`
          : `${items.length} éléments restaurés`,
      ),
    onError: (error) => toast.error(errorMessage(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: PROJECTS_KEY }),
  })

  const erase = useMutation({
    mutationFn: ({ items, all: everything }: { items: TrashItem[]; all: boolean }) =>
      api<{ deleted: number; kept: number }>('/trash/delete', {
        method: 'POST',
        body: everything
          ? {
              all: true,
              ...(search.type ? { type: API_TYPE[search.type] } : {}),
              ...(search.projet ? { projectId: search.projet } : {}),
            }
          : { items: items.map((item) => ({ type: item.type, id: item.id })) },
      }),
    onMutate: async ({ items }) => {
      await queryClient.cancelQueries({ queryKey: trashQuery.queryKey })
      return { previous: optimistic(new Set(items.map(itemKey))) }
    },
    onSuccess: ({ deleted, kept }, { items }) => {
      if (kept > 0) {
        toast.info(`${deleted} supprimé${deleted > 1 ? 's' : ''} définitivement`, {
          description: `${kept} conservé${kept > 1 ? 's' : ''} : retenu${kept > 1 ? 's' : ''} par une version du cahier des charges.`,
        })
        return
      }
      toast.success(
        items.length === 1
          ? `« ${items[0]!.name} » est supprimé définitivement.`
          : `${items.length} éléments supprimés définitivement`,
      )
    },
    onError: (error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(trashQuery.queryKey, context.previous)
      toast.error(errorMessage(error))
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: PROJECTS_KEY }),
  })

  function toggle(item: TrashItem, range: boolean) {
    const key = itemKey(item)
    setSelected((current) => {
      const next = new Set(current)
      const on = !current.has(key)
      // Maj + clic: everything between the last item clicked and this one.
      const from = anchor.current ? order.findIndex((i) => itemKey(i) === anchor.current) : -1
      const to = order.findIndex((i) => itemKey(i) === key)
      const span =
        range && from >= 0 ? order.slice(Math.min(from, to), Math.max(from, to) + 1) : [item]
      for (const one of span) {
        if (on) next.add(itemKey(one))
        else next.delete(itemKey(one))
      }
      return next
    })
    anchor.current = key
  }

  // Ctrl A selects what is shown, Échap clears, R restores, Suppr deletes for good.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || typing(event.target)) return
      const key = event.key.toLowerCase()
      if ((event.ctrlKey || event.metaKey) && key === 'a') {
        event.preventDefault()
        setSelected(new Set(visible.map(itemKey)))
      } else if (event.ctrlKey || event.metaKey || event.altKey) {
        return
      } else if (event.key === 'Escape' && selected.size > 0) {
        event.preventDefault()
        setSelected(new Set())
      } else if (key === 'r' && chosen.length > 0) {
        event.preventDefault()
        restore.mutate(chosen)
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && chosen.length > 0) {
        event.preventDefault()
        setConfirm({ items: chosen, all: false })
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const setSearch = (next: Partial<TrashSearch>) =>
    navigate({ search: (current) => ({ ...current, ...next }), replace: true })
  const project = search.projet ? projects.get(search.projet) : undefined

  return (
    <main className="relative min-h-full" aria-labelledby="trash-title">
      <div className="mx-auto flex max-w-[1080px] flex-col gap-5 px-4 pt-8 pb-32 sm:px-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1
              id="trash-title"
              className="flex items-center gap-2.5 text-[22px] font-semibold tracking-[-0.02em]"
            >
              <TrashIcon className="size-5" />
              Corbeille
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Les éléments supprimés restent ici {TRASH_RETENTION_DAYS} jours, puis sont effacés
              définitivement.
            </p>
          </div>
          <Button
            variant="outline"
            className="text-destructive-soft"
            disabled={visible.length === 0}
            onClick={() => setConfirm({ items: visible, all: !search.q })}
          >
            {filtered ? 'Vider ces éléments' : 'Vider la corbeille'}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="group"
            aria-label="Type"
            className="flex rounded-[9px] border bg-card p-[3px] text-[13px]"
          >
            {FILTERS.map((filter) =>
              'soon' in filter ? (
                <span
                  key={filter.label}
                  aria-disabled="true"
                  className="flex items-center gap-1.5 px-3 py-1 text-muted-foreground opacity-60"
                >
                  {filter.label}
                  <SoonTag className="ml-0" />
                </span>
              ) : (
                <button
                  key={filter.label}
                  type="button"
                  aria-pressed={search.type === filter.value}
                  onClick={() => setSearch({ type: filter.value })}
                  className="flex items-center gap-1.5 rounded-[7px] border border-transparent px-3 py-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-pressed:border-input aria-pressed:bg-secondary aria-pressed:text-foreground"
                >
                  {filter.label}
                  <span className="num opacity-60">
                    {all.filter((item) => matches(item, filter.value)).length || ''}
                  </span>
                </button>
              ),
            )}
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="outline"
                  size="sm"
                  className={cn(project && 'border-input bg-secondary')}
                />
              }
            >
              {project ? (
                <>
                  <ProjectIcon icon={project.icon} className="size-3.5" />
                  {project.name}
                </>
              ) : (
                'Projet'
              )}
              <ChevronDown aria-hidden className="opacity-60" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
              <DropdownMenuRadioGroup
                value={search.projet ?? ''}
                onValueChange={(value) => setSearch({ projet: value || undefined })}
              >
                <DropdownMenuRadioItem value="" closeOnClick>
                  Tous les projets
                </DropdownMenuRadioItem>
                <DropdownMenuSeparator />
                {(data?.projects ?? []).map((p) => (
                  <DropdownMenuRadioItem key={p.id} value={p.id} closeOnClick>
                    <ProjectIcon icon={p.icon} className="size-3.5 text-muted-foreground" />
                    <span className="truncate">{p.name}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="relative ml-auto w-full sm:w-[260px]">
            <Search
              aria-hidden
              className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle"
            />
            <Input
              type="search"
              aria-label="Rechercher dans la corbeille"
              placeholder="Rechercher dans la corbeille"
              defaultValue={search.q}
              className="pl-9"
              onChange={(event) => setSearch({ q: event.target.value || undefined })}
            />
          </div>
        </div>

        {visible.length === 0 ? (
          <div className="rounded-xl border bg-card">
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <TrashIcon />
                </EmptyMedia>
                <EmptyTitle>{filtered ? 'Rien ne correspond' : 'La corbeille est vide'}</EmptyTitle>
                <EmptyDescription>
                  {filtered
                    ? 'Changez de filtre pour voir les autres éléments supprimés.'
                    : 'Les projets, tâches et fichiers que vous supprimez arrivent ici.'}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </div>
        ) : (
          <div
            role="grid"
            aria-label="Éléments supprimés"
            aria-multiselectable="true"
            className="overflow-hidden rounded-xl border bg-card"
          >
            {(['today', 'week', 'older'] as const)
              .filter((group) => groups[group].length > 0)
              .map((group) => (
                <div key={group} role="rowgroup" aria-label={GROUP_LABELS[group]}>
                  <div className="flex justify-between px-4 pt-3.5 pb-2 text-[11px] font-semibold tracking-[0.06em] text-subtle uppercase">
                    <span>{GROUP_LABELS[group]}</span>
                    <span className="num">{groups[group].length}</span>
                  </div>
                  {groups[group].map((item) => (
                    <TrashRow
                      key={itemKey(item)}
                      item={item}
                      project={projects.get(item.projectId)}
                      meId={me.user.id}
                      selected={selected.has(itemKey(item))}
                      onToggle={(range) => toggle(item, range)}
                      onRestore={() => restore.mutate([item])}
                      onDelete={() => setConfirm({ items: [item], all: false })}
                    />
                  ))}
                </div>
              ))}
          </div>
        )}

        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <Info aria-hidden className="mt-px size-3.5 flex-none" />
          Vous voyez les éléments des projets dont vous êtes membre. Une restauration remet
          l’élément à sa place d’origine ; si son dossier n’existe plus, il revient à la racine du
          projet. Les suppressions restent inscrites au journal d’audit.
        </p>
      </div>

      {chosen.length > 0 ? (
        <div
          role="toolbar"
          aria-label="Actions sur la sélection"
          className="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2.5 rounded-xl border border-input bg-secondary py-2 pr-2 pl-4 text-sm whitespace-nowrap shadow-lg md:left-[calc(50%+132px)]"
        >
          <ListChecks aria-hidden className="size-4 text-muted-foreground" />
          <span className="num">
            {chosen.length} sélectionné{chosen.length > 1 ? 's' : ''}
          </span>
          <span aria-hidden className="mx-1 h-5 w-px bg-input" />
          <Button aria-keyshortcuts="R" onClick={() => restore.mutate(chosen)}>
            Restaurer
            <Shortcut keys={['R']} />
          </Button>
          <Button
            variant="outline"
            className="text-destructive-soft"
            aria-keyshortcuts={shortcutAria(['Delete'])}
            onClick={() => setConfirm({ items: chosen, all: false })}
          >
            Supprimer définitivement
            <Shortcut keys={['Delete']} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Annuler la sélection (Échap)"
            onClick={() => setSelected(new Set())}
          >
            <X aria-hidden />
          </Button>
        </div>
      ) : null}

      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm?.items.length === 1
                ? `Supprimer définitivement « ${confirm.items[0]!.name} » ?`
                : `Supprimer définitivement ${confirm?.items.length ?? 0} éléments ?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.items.some((item) => item.type === 'project')
                ? 'Un projet part avec tout son contenu : tâches, phases, fichiers. '
                : ''}
              Ils ne pourront plus être restaurés. La suppression est inscrite au journal d’audit,
              avec votre nom.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (confirm) erase.mutate(confirm)
                setConfirm(null)
              }}
            >
              Supprimer définitivement
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  )
}

function TrashRow({
  item,
  project,
  meId,
  selected,
  onToggle,
  onRestore,
  onDelete,
}: {
  item: TrashItem
  project: Trash['projects'][number] | undefined
  meId: string
  selected: boolean
  onToggle: (range: boolean) => void
  onRestore: () => void
  onDelete: () => void
}) {
  const detail =
    item.type === 'task'
      ? item.key
      : item.type === 'file'
        ? formatSize(item.size ?? 0)
        : item.type === 'folder'
          ? `${item.holds?.items ?? 0} élément${(item.holds?.items ?? 0) > 1 ? 's' : ''}`
          : [
              item.holds?.tasks
                ? `${item.holds.tasks} tâche${item.holds.tasks > 1 ? 's' : ''}`
                : '',
              item.holds?.files
                ? `${item.holds.files} fichier${item.holds.files > 1 ? 's' : ''}`
                : '',
            ]
              .filter(Boolean)
              .join(', ') || 'vide'
  return (
    <div
      role="row"
      aria-selected={selected}
      className={cn(
        'group/row flex items-center gap-3.5 border-t px-4 py-3 first-of-type:border-t-0',
        selected ? 'bg-primary/6' : 'hover:bg-foreground/3',
      )}
    >
      <span role="gridcell" className="flex">
        <Checkbox
          checked={selected}
          aria-label={`Sélectionner ${item.name}`}
          onClick={(event) => {
            event.preventDefault()
            onToggle(event.shiftKey)
          }}
        />
      </span>
      <span role="gridcell" className="flex min-w-0 flex-1 items-center gap-3">
        {item.type === 'project' && project ? (
          <ProjectIcon
            icon={project.icon}
            className="size-[18px] flex-none text-muted-foreground"
          />
        ) : item.type === 'task' ? (
          <ListChecks aria-hidden className="size-[18px] flex-none text-module-tasks" />
        ) : item.type === 'folder' ? (
          <Folder aria-hidden className="size-[18px] flex-none text-muted-foreground" />
        ) : (
          <FileIcon file={{ name: item.name, contentType: '' }} />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-medium">{item.name}</span>
            {item.type === 'project' ? (
              <span className="hidden flex-none rounded-full bg-secondary px-2 text-[11px] leading-5 text-foreground-2 sm:inline">
                Restaure tout son contenu
              </span>
            ) : null}
          </span>
          <span className="mt-0.5 flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            <span className="num truncate">
              {TYPE_LABELS[item.type]} · {detail}
            </span>
            {item.type !== 'project' && project ? (
              <Link
                to="/projets/$projectId"
                params={{ projectId: project.id }}
                className="inline-flex min-w-0 items-center gap-1.5 hover:text-foreground"
              >
                <ProjectIcon icon={project.icon} className="size-3 flex-none" />
                <span className="truncate">{project.name}</span>
              </Link>
            ) : null}
          </span>
        </span>
      </span>
      <span
        role="gridcell"
        className="hidden w-[190px] text-xs leading-snug text-muted-foreground md:block"
      >
        Supprimé par {item.deletedByName ?? 'un ancien membre'}
        {item.deletedById === meId ? ' (vous)' : ''}
        <br />
        <span className="num">{deletedWhen(item.deletedAt)}</span>
      </span>
      <span
        role="gridcell"
        className="num hidden w-24 text-right text-xs text-muted-foreground sm:block"
      >
        {timeLeft(item.purgeAt)}
      </span>
      <span role="gridcell" className="flex gap-1.5">
        <Button
          variant="outline"
          size="sm"
          onClick={onRestore}
          aria-label={`Restaurer ${item.name}`}
        >
          Restaurer
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Plus d’actions pour ${item.name}`}
              />
            }
          >
            <MoreHorizontal aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuItem onClick={onRestore}>Restaurer</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={onDelete}>
              Supprimer définitivement…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </span>
    </div>
  )
}
