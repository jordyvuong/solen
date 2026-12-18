import { Segmented, SegmentedItem, segmentedItem } from '#components/segmented'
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
import {
  ChevronDown,
  Folder,
  ListChecks,
  MessageSquareText,
  MoreHorizontal,
  Search,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { SoonTag } from '#components/app-shell/soon'
import { TrashIcon } from '#components/icons'
import { FileIcon } from '#components/project-files'
import { ProjectIcon } from '#components/project-icon'
import { Shortcut } from '#components/shortcut'
import { UserAvatar } from '#components/user-avatar'
import { api } from '#lib/api'
import { formatSize } from '#lib/files'
import { errorMessage } from '#lib/messages'
import { PROJECTS_KEY } from '#lib/projects'
import { shortcutAria } from '#lib/shortcuts'
import { useKeyShortcut } from '#lib/key-shortcut'
import {
  daysLeft,
  deletedWhen,
  itemKey,
  restoreItem,
  timeLeft,
  trashQuery,
  type Trash,
  type TrashItem,
} from '#lib/trash'

/** "fichiers" covers files and folders; documents come later. */
const FILTERS = [
  { value: undefined, label: 'Tout' },
  { value: 'taches', label: 'Tâches' },
  { value: 'documents', label: 'Documents', soon: true },
  { value: 'fichiers', label: 'Fichiers' },
  { value: 'reunions', label: 'Réunions' },
  { value: 'projets', label: 'Projets' },
] as const
type Filter = 'taches' | 'fichiers' | 'reunions' | 'projets'

const heldOn = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' })

interface TrashSearch {
  type?: Filter
  projet?: string
  q?: string
}

const matches = (item: TrashItem, filter: Filter | undefined) =>
  !filter ||
  (filter === 'taches' && item.type === 'task') ||
  (filter === 'fichiers' && (item.type === 'file' || item.type === 'folder')) ||
  (filter === 'reunions' && item.type === 'meeting') ||
  (filter === 'projets' && item.type === 'project')

/** The columns, shared by the header and the rows; the narrow view keeps the name. */
const COLUMNS =
  'grid grid-cols-[1rem_minmax(0,1fr)_1.75rem] items-center gap-x-4 pr-3 pl-4 sm:grid-cols-[1rem_minmax(0,1fr)_7rem_1.75rem] md:grid-cols-[1rem_minmax(0,1fr)_11rem_7rem_1.75rem]'

const API_TYPE = {
  taches: 'task',
  fichiers: 'file',
  reunions: 'meeting',
  projets: 'project',
} as const

export const Route = createFileRoute('/_app/projets/corbeille')({
  staticData: { title: 'Corbeille' },
  validateSearch: (search: Record<string, unknown>): TrashSearch => ({
    ...(search.type === 'taches' ||
    search.type === 'fichiers' ||
    search.type === 'reunions' ||
    search.type === 'projets'
      ? { type: search.type }
      : {}),
    ...(typeof search.projet === 'string' && search.projet ? { projet: search.projet } : {}),
    ...(typeof search.q === 'string' && search.q ? { q: search.q } : {}),
  }),
  head: () => ({ meta: [{ title: 'Corbeille · Ariane' }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(trashQuery),
  component: TrashPage,
})

/** Nothing at all when empty: an empty span would still take its gap beside the label. */
const FilterCount = ({ of }: { of: number }) =>
  of > 0 ? <span className="num opacity-60">{of}</span> : null

function typing(target: EventTarget | null) {
  const element = target as HTMLElement | null
  return Boolean(
    element?.closest(
      'input:not([type=checkbox]), textarea, [contenteditable="true"], [role="dialog"]:not([data-closed]), [role="alertdialog"], [role="menu"]',
    ),
  )
}

/**
 * One trash for everything the user may restore (mockup "Corbeille"): a table,
 * latest deletion first, filtered by type and project, several items at once with
 * the bar at the bottom. Restoring puts an item back; deleting for good cannot be undone and is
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

  const everything = visible.length > 0 && chosen.length === visible.length
  const searchField = useRef<HTMLInputElement>(null)
  useKeyShortcut('/', () => searchField.current?.focus())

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
      const from = anchor.current ? visible.findIndex((i) => itemKey(i) === anchor.current) : -1
      const to = visible.findIndex((i) => itemKey(i) === key)
      const span =
        range && from >= 0 ? visible.slice(Math.min(from, to), Math.max(from, to) + 1) : [item]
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
      <div className="mx-auto flex max-w-[1080px] flex-col px-4 pt-9 pb-32 sm:px-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 id="trash-title" className="text-2xl font-semibold tracking-[-0.02em]">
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

        <div className="mt-6 mb-3 flex flex-wrap items-center gap-2">
          <Segmented label="Type" className="h-9">
            {FILTERS.map((filter) =>
              'soon' in filter ? (
                <span
                  key={filter.label}
                  aria-disabled="true"
                  className={cn(segmentedItem, 'opacity-60 hover:text-muted-foreground')}
                >
                  {filter.label}
                  <SoonTag className="ml-0" />
                </span>
              ) : (
                <SegmentedItem
                  key={filter.label}
                  chosen={search.type === filter.value}
                  onClick={() => setSearch({ type: filter.value })}
                >
                  {filter.label}
                  <FilterCount of={all.filter((item) => matches(item, filter.value)).length} />
                </SegmentedItem>
              ),
            )}
          </Segmented>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="outline"
                  size="lg"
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
                {/* No line with nothing under it: an empty trash names no project. */}
                {data?.projects.length ? <DropdownMenuSeparator /> : null}
                {(data?.projects ?? []).map((p) => (
                  <DropdownMenuRadioItem key={p.id} value={p.id} closeOnClick>
                    <ProjectIcon icon={p.icon} className="size-3.5 text-muted-foreground" />
                    <span className="truncate">{p.name}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="relative ml-auto w-full sm:w-[220px]">
            <Search
              aria-hidden
              className="absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-subtle"
            />
            <Input
              ref={searchField}
              type="search"
              aria-label="Rechercher dans la corbeille"
              aria-keyshortcuts="/"
              placeholder="Rechercher"
              defaultValue={search.q}
              className="h-9 pr-9 pl-9"
              onChange={(event) => setSearch({ q: event.target.value || undefined })}
            />
            <span aria-hidden className="absolute top-1/2 right-2 flex -translate-y-1/2">
              <Shortcut keys={['/']} />
            </span>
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
                    : 'Les projets, tâches, fichiers et réunions que vous supprimez arrivent ici.'}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </div>
        ) : (
          <div
            role="grid"
            aria-label="Éléments supprimés"
            aria-multiselectable="true"
            className="overflow-hidden rounded-xl border border-input bg-card"
          >
            <div role="rowgroup">
              <div
                role="row"
                className={cn(COLUMNS, 'h-10 border-b bg-secondary/50 text-xs font-medium')}
              >
                <span role="columnheader" className="flex">
                  <Checkbox
                    checked={everything}
                    indeterminate={!everything && chosen.length > 0}
                    aria-label="Tout sélectionner"
                    onClick={(event) => {
                      event.preventDefault()
                      setSelected(new Set(everything ? [] : visible.map(itemKey)))
                    }}
                  />
                </span>
                <span role="columnheader">Nom</span>
                <span role="columnheader" className="hidden md:block">
                  Supprimé
                </span>
                <span role="columnheader" className="hidden sm:block">
                  Effacement
                </span>
                <span role="columnheader">
                  <span className="sr-only">Actions</span>
                </span>
              </div>
            </div>
            <div role="rowgroup">
              {visible.map((item) => (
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
          </div>
        )}

        {visible.length > 0 ? (
          <p className="mx-0.5 mt-3.5 text-xs text-muted-foreground">
            <span className="num">
              {visible.length} élément{visible.length > 1 ? 's' : ''}
            </span>{' '}
            · Un élément restauré retrouve sa place, ou la racine du projet si son dossier n’existe
            plus.
          </p>
        ) : null}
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
  const count = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`
  // Where it was: "Refonte du site › Tâches", then what tells it apart.
  const place = {
    project: '',
    task: 'Tâches',
    file: 'Fichiers',
    folder: 'Fichiers',
    meeting: 'Comptes rendus',
  }[item.type]
  const detail =
    item.type === 'meeting'
      ? `réunion du ${heldOn.format(new Date(item.heldAt!))}`
      : item.type === 'task'
        ? item.key
        : item.type === 'file'
          ? formatSize(item.size ?? 0)
          : item.type === 'folder'
            ? `dossier, ${count(item.holds?.items ?? 0, 'élément')}`
            : [
                item.holds?.tasks ? count(item.holds.tasks, 'tâche') : '',
                item.holds?.files ? count(item.holds.files, 'fichier') : '',
              ]
                .filter(Boolean)
                .join(', ') || 'vide'
  const days = daysLeft(item.purgeAt)
  const who = `Supprimé par ${item.deletedByName ?? 'un ancien membre'}${item.deletedById === meId ? ' (vous)' : ''}`
  return (
    <div
      role="row"
      aria-selected={selected}
      className={cn(
        COLUMNS,
        'group/row min-h-14 border-b py-2 last:border-b-0',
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
      <span role="gridcell" className="flex min-w-0 items-center gap-3">
        {item.type === 'project' && project ? (
          <ProjectIcon
            icon={project.icon}
            className="size-[18px] flex-none text-muted-foreground"
          />
        ) : item.type === 'task' ? (
          <ListChecks aria-hidden className="size-[18px] flex-none text-module-tasks" />
        ) : item.type === 'meeting' ? (
          <MessageSquareText aria-hidden className="size-[18px] flex-none text-muted-foreground" />
        ) : item.type === 'folder' ? (
          <Folder aria-hidden className="size-[18px] flex-none text-muted-foreground" />
        ) : (
          <FileIcon file={{ name: item.name, contentType: '' }} />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{item.name}</span>
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">
            {item.type === 'project' ? (
              'Projet · '
            ) : project ? (
              <>
                <Link
                  to="/projets/$projectId"
                  params={{ projectId: project.id }}
                  className="hover:text-foreground"
                >
                  {project.name}
                </Link>
                {` › ${place} · `}
              </>
            ) : null}
            <span className="num">{detail}</span>
          </span>
        </span>
      </span>
      <span
        role="gridcell"
        title={who}
        className="hidden min-w-0 items-center gap-2 text-[13px] text-muted-foreground md:flex"
      >
        <UserAvatar
          name={item.deletedByName ?? '?'}
          image={item.deletedByImage}
          size="sm"
          className="flex-none"
        />
        <span className="sr-only">{who}, </span>
        <span className="num truncate">{deletedWhen(item.deletedAt)}</span>
      </span>
      <span
        role="gridcell"
        className={cn(
          'num hidden text-[13px] sm:block',
          days <= 3 ? 'text-warning-soft' : 'text-muted-foreground',
        )}
      >
        {timeLeft(days)}
      </span>
      <span role="gridcell" className="flex justify-end">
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
