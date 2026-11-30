import { canEditFiles, seesAllFiles, subtreeIds } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import { Checkbox } from '@repo/ui/components/checkbox'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@repo/ui/components/empty'
import { cn } from '@repo/ui/lib/utils'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, notFound } from '@tanstack/react-router'
import {
  ChevronRight,
  Download,
  FolderInput,
  FolderPlus,
  Trash2,
  Upload as UploadIcon,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import { toast } from 'sonner'
import { FilePreview } from '#components/file-preview'
import { UploadRefusals } from '#components/upload-refusals'
import { FilesFolderIcon } from '#components/icons'
import {
  FileDetails,
  FileIcon,
  FolderDetails,
  FolderIcon,
  ItemRow,
  MoveDialog,
  RenameField,
  UploadRow,
} from '#components/project-files'
import { Shortcut } from '#components/shortcut'
import { TopBarAction } from '#components/app-shell/top-bar-slot'
import { showUndoToast } from '#components/undo-toast'
import { api, ApiError } from '#lib/api'
import {
  refusalBeforeUpload,
  type Refusal,
  download,
  fileUrl,
  filesQuery,
  folderPath,
  formatSize,
  uploadFile,
  useFilesChange,
  type FilesTree,
  type ProjectFile,
  type ProjectFolder,
  type Upload,
} from '#lib/files'
import { errorMessage } from '#lib/messages'
import { PROJECTS_KEY, projectQuery } from '#lib/projects'
import { shortcutAria } from '#lib/shortcuts'

interface FilesSearch {
  /** The open folder; the project's root by default. */
  dossier?: string
  /** The file open in the preview. */
  fichier?: string
}

export const Route = createFileRoute('/_app/projets/$projectId_/fichiers')({
  staticData: { title: 'Projets' },
  validateSearch: (search: Record<string, unknown>): FilesSearch => ({
    ...(typeof search.dossier === 'string' && search.dossier ? { dossier: search.dossier } : {}),
    ...(typeof search.fichier === 'string' && search.fichier ? { fichier: search.fichier } : {}),
  }),
  loader: async ({ context, params }) => {
    try {
      const [project] = await Promise.all([
        context.queryClient.ensureQueryData(projectQuery(params.projectId)),
        context.queryClient.ensureQueryData(filesQuery(params.projectId)),
      ])
      return { crumb: project.name, section: 'Fichiers' }
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) throw notFound()
      throw error
    }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: `Fichiers · ${loaderData?.crumb ?? 'Projet'} · Ariane` }],
  }),
  notFoundComponent: () => (
    <div className="px-7 py-10 text-sm text-muted-foreground">
      Ce projet n’existe pas ou ne vous est pas visible.{' '}
      <Link to="/" className="text-foreground underline underline-offset-4">
        Retour à l’accueil
      </Link>
    </div>
  ),
  component: FilesPage,
})

function typing(target: EventTarget | null) {
  const element = target as HTMLElement | null
  return Boolean(
    element?.closest(
      // A file picker is not a text field, nor a dialog on its way out: N and D still work.
      'input:not([type=file]), textarea, select, [contenteditable="true"], [role="dialog"]:not([data-closed]), [role="menu"]',
    ),
  )
}

const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files')

/**
 * The files of a project (cahier des charges, module 6): its folders, a drop
 * anywhere to upload, versions when a name comes back, several items at once,
 * and the project's trash in the Corbeille page. Guests see
 * Livrables only, read-only (docs/adr/0006-fichiers.md).
 */
function FilesPage() {
  const { me } = Route.useRouteContext()
  const { projectId } = Route.useParams()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const queryClient = useQueryClient()
  const { data: project } = useQuery(projectQuery(projectId))
  const { data: tree } = useQuery(filesQuery(projectId))

  const picker = useRef<HTMLInputElement>(null)
  const [uploads, setUploads] = useState<Upload[]>([])
  const [creatingFolder, setCreatingFolder] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [moving, setMoving] = useState<
    { kind: 'file' | 'folder'; id: string; name: string }[] | null
  >(null)
  /** Files dragged from the computer: over the page (null) or over one folder. */
  const [dropOn, setDropOn] = useState<string | null | undefined>(undefined)
  const dragDepth = useRef(0)

  const canEdit =
    Boolean(project) &&
    project!.status !== 'closed' &&
    canEditFiles({ orgRole: me.role ?? 'member', projectRole: project!.myRole })

  const folderId =
    search.dossier && tree?.folders.some((f) => f.id === search.dossier) ? search.dossier : null
  const open = (dossier: string | null) =>
    navigate({ search: dossier ? { dossier } : {}, replace: false })
  /** Opens a file in the preview; moving between files replaces the entry, not adds one. */
  const preview = (fichier: string | undefined, replace = false) =>
    navigate({ search: (current) => ({ ...current, fichier }), replace })

  const rename = useFilesChange(
    projectId,
    ({ kind, id, name }: { kind: 'file' | 'folder'; id: string; name: string }) =>
      api(`/projects/${projectId}/${kind === 'file' ? 'files' : 'folders'}/${id}`, {
        method: 'PATCH',
        body: { name },
      }),
    (current, { kind, id, name }) =>
      kind === 'file'
        ? { ...current, files: current.files.map((f) => (f.id === id ? { ...f, name } : f)) }
        : { ...current, folders: current.folders.map((f) => (f.id === id ? { ...f, name } : f)) },
  )
  type Ref = { kind: 'file' | 'folder'; id: string; name: string }
  /** One request per item, in turn: each takes the project's lock. */
  async function each(items: Ref[], request: (item: Ref) => Promise<unknown>) {
    for (const item of items) await request(item)
  }
  const itemPath = (item: Ref) =>
    `/projects/${projectId}/${item.kind === 'file' ? 'files' : 'folders'}/${item.id}`
  const keysOf = (items: Ref[]) => new Set(items.map((item) => `${item.kind}:${item.id}`))

  const move = useFilesChange(
    projectId,
    ({ items, to }: { items: Ref[]; to: string | null }) =>
      each(items, (item) =>
        api(itemPath(item), {
          method: 'PATCH',
          body: item.kind === 'file' ? { folderId: to } : { parentId: to },
        }),
      ),
    (current, { items, to }) => {
      const keys = keysOf(items)
      return {
        ...current,
        files: current.files.map((f) => (keys.has(`file:${f.id}`) ? { ...f, folderId: to } : f)),
        folders: current.folders.map((f) =>
          keys.has(`folder:${f.id}`) ? { ...f, parentId: to } : f,
        ),
      }
    },
  )
  const restore = useFilesChange(
    projectId,
    (items: Ref[]) => each(items, (item) => api(`${itemPath(item)}/restore`, { method: 'POST' })),
    (current) => current,
  )
  const trashMany = useFilesChange(
    projectId,
    (items: Ref[]) => each(items, (item) => api(itemPath(item), { method: 'DELETE' })),
    (current, items) => {
      const keys = keysOf(items)
      return {
        ...current,
        files: current.files.filter((f) => !keys.has(`file:${f.id}`)),
        folders: current.folders.filter((f) => !keys.has(`folder:${f.id}`)),
      }
    },
  )
  const createFolder = useFilesChange(
    projectId,
    ({ name, parentId }: { name: string; parentId: string | null; tempId: string }) =>
      api(`/projects/${projectId}/folders`, { method: 'POST', body: { name, parentId } }),
    (current, { name, parentId, tempId }) => ({
      ...current,
      folders: [
        ...current.folders,
        {
          id: tempId,
          parentId,
          name,
          kind: null,
          createdAt: new Date().toISOString(),
          deletedAt: null,
          deletedByName: null,
          purgeAt: null,
        },
      ],
    }),
  )

  /** To the trash, one item or a selection; one toast undoes them all (Ctrl Z). */
  function putInTrash(items: Ref[]) {
    const kept = items.filter(
      (item) => item.kind === 'file' || !tree?.folders.find((f) => f.id === item.id)?.kind,
    )
    if (kept.length < items.length)
      toast.error('Les dossiers par défaut du projet restent en place.')
    if (kept.length === 0) return
    setSelected(new Set())
    trashMany.mutate(kept, {
      onSuccess: () =>
        showUndoToast({
          title:
            kept.length > 1
              ? `${kept.length} éléments mis à la corbeille`
              : kept[0]!.kind === 'file'
                ? 'Fichier mis à la corbeille'
                : 'Dossier mis à la corbeille',
          description: kept.length > 1 ? 'Ils restent 30 jours dans la corbeille.' : kept[0]!.name,
          onUndo: () => restore.mutate(kept),
        }),
    })
  }

  // Selection, by "file:<id>" / "folder:<id>", in the open folder only.
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const anchor = useRef<string | null>(null)
  const [selectionFolder, setSelectionFolder] = useState(search.dossier)
  if (selectionFolder !== search.dossier) {
    setSelectionFolder(search.dossier)
    setSelected(new Set())
  }

  /** Uploads one after the other; each row shows its progress, then becomes the file. */
  /** The files of the last drop that did not go in: shown in a dialog, each with its reason. */
  const [refused, setRefused] = useState<{ refusals: Refusal[]; sent: number }>({
    refusals: [],
    sent: 0,
  })

  async function startUploads(all: File[], target: string | null | { version: string }) {
    if (!canEdit || all.length === 0) return
    // Programs and files too large are refused here, without sending them for nothing.
    const refusals: Refusal[] = []
    const files = all.filter((file) => {
      const code = refusalBeforeUpload(file, tree?.limits?.maxFileBytes)
      if (code) refusals.push({ name: file.name, size: file.size, code })
      return !code
    })
    // A new version shows its progress in its file's folder, under the file's name.
    const replaced =
      target && typeof target === 'object'
        ? tree?.files.find((f) => f.id === target.version)
        : undefined
    const batch = files.map((file) => ({
      file,
      upload: {
        key: `${Date.now()}-${Math.random()}`,
        name: replaced ? `${replaced.name} (nouvelle version)` : file.name,
        folderId: replaced ? replaced.folderId : (target as string | null),
        size: file.size,
        progress: 0,
      } satisfies Upload,
    }))
    setUploads((current) => [...current, ...batch.map((b) => b.upload)])
    let sent = 0
    for (const { file, upload } of batch) {
      try {
        const result = await uploadFile(projectId, file, target, (progress) =>
          setUploads((current) =>
            current.map((u) => (u.key === upload.key ? { ...u, progress } : u)),
          ),
        )
        sent++
        // The file joins the list before its upload row goes: no flicker.
        queryClient.setQueryData(
          filesQuery(projectId).queryKey,
          (current: FilesTree | undefined) =>
            current
              ? { ...current, files: [...current.files.filter((f) => f.id !== result.id), result] }
              : current,
        )
        if (result.replaced) {
          toast.success(`Version ${result.version} de ${result.name}`, {
            description: 'La version précédente est conservée.',
          })
        }
      } catch (error) {
        if (error instanceof ApiError) {
          refusals.push({ name: file.name, size: file.size, code: error.code })
        } else {
          toast.error(`${file.name} n’a pas pu être déposé`, { description: errorMessage(error) })
        }
      } finally {
        setUploads((current) => current.filter((u) => u.key !== upload.key))
      }
    }
    if (refusals.length > 0) setRefused({ refusals, sent })
    else if (sent > 1) toast.success(`${sent} fichiers déposés`)
    void queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY, projectId, 'files'] })
  }

  /** "Déposer une nouvelle version…": the picked file, whatever its name, becomes the next version. */
  const versionFor = useRef<string | null>(null)
  const versionPicker = useRef<HTMLInputElement>(null)
  function pickVersionFor(fileId: string) {
    versionFor.current = fileId
    versionPicker.current?.click()
  }

  const folders = (tree?.folders ?? [])
    .filter((f) => f.parentId === folderId)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
  const files = (tree?.files ?? [])
    .filter((f) => f.folderId === folderId)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
  const pending = uploads.filter((u) => u.folderId === folderId)
  const order: Ref[] = [
    ...folders.map((f) => ({ kind: 'folder' as const, id: f.id, name: f.name })),
    ...files.map((f) => ({ kind: 'file' as const, id: f.id, name: f.name })),
  ]
  const chosen = order.filter((item) => selected.has(`${item.kind}:${item.id}`))
  const chosenFiles = chosen.filter((item) => item.kind === 'file')

  function toggle(item: Ref, range: boolean) {
    const key = `${item.kind}:${item.id}`
    const from = anchor.current
      ? order.findIndex((i) => `${i.kind}:${i.id}` === anchor.current)
      : -1
    const to = order.findIndex((i) => `${i.kind}:${i.id}` === key)
    const span =
      range && from >= 0 ? order.slice(Math.min(from, to), Math.max(from, to) + 1) : [item]
    setSelected((current) => {
      const next = new Set(current)
      const on = !current.has(key)
      for (const one of span) {
        if (on) next.add(`${one.kind}:${one.id}`)
        else next.delete(`${one.kind}:${one.id}`)
      }
      return next
    })
    anchor.current = key
  }
  const selectFor = (kind: 'file' | 'folder', item: { id: string; name: string }) => ({
    checked: selected.has(`${kind}:${item.id}`),
    onToggle: (range: boolean) => toggle({ kind, id: item.id, name: item.name }, range),
  })

  // D: upload files, N: new folder; Ctrl A selects the folder's items, Échap clears,
  // Suppr puts the selection in the trash (DESIGN.md: each common action has its key).
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || typing(event.target) || !tree) return
      const key = event.key.toLowerCase()
      if ((event.ctrlKey || event.metaKey) && key === 'a') {
        event.preventDefault()
        setSelected(new Set(order.map((item) => `${item.kind}:${item.id}`)))
        return
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key === 'Escape' && selected.size > 0) {
        event.preventDefault()
        setSelected(new Set())
        return
      }
      if (!canEdit) return
      // Suppr, or ⌫ on a Mac keyboard (its "delete" key is Backspace).
      if ((event.key === 'Delete' || event.key === 'Backspace') && chosen.length > 0) {
        event.preventDefault()
        putInTrash(chosen)
      } else if (key === 'd') {
        event.preventDefault()
        picker.current?.click()
      } else if (key === 'n') {
        event.preventDefault()
        setCreatingFolder(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  if (!project || !tree) return null

  const path = folderPath(tree.folders, folderId)
  const here = path.at(-1)
  const countIn = (id: string) =>
    tree.folders.filter((f) => f.parentId === id).length +
    tree.files.filter((f) => f.folderId === id).length
  // The open folder's own files, or the whole project at its root.
  const counted = here ? files : tree.files
  const countedSize = counted.reduce((sum, f) => sum + f.size, 0)

  const dropHandlers = canEdit
    ? {
        onDragEnter: (event: DragEvent) => {
          if (!hasFiles(event)) return
          dragDepth.current++
          setDropOn((current) => (current === undefined ? null : current))
        },
        onDragLeave: (event: DragEvent) => {
          if (!hasFiles(event)) return
          dragDepth.current--
          if (dragDepth.current <= 0) {
            dragDepth.current = 0
            setDropOn(undefined)
          }
        },
        onDragOver: (event: DragEvent) => {
          if (!hasFiles(event)) return
          event.preventDefault()
          const row = (event.target as HTMLElement).closest<HTMLElement>('[data-folder-id]')
          setDropOn(row?.dataset.folderId ?? null)
        },
        onDrop: (event: DragEvent) => {
          if (!hasFiles(event)) return
          event.preventDefault()
          const row = (event.target as HTMLElement).closest<HTMLElement>('[data-folder-id]')
          dragDepth.current = 0
          setDropOn(undefined)
          void startUploads([...event.dataTransfer.files], row?.dataset.folderId ?? folderId)
        },
      }
    : {}

  const actionsFor = (kind: 'file' | 'folder', item: ProjectFile | ProjectFolder) => ({
    canEdit,
    open: () => {
      if (kind === 'folder') return void open(item.id)
      void preview(item.id)
    },
    download:
      kind === 'file' ? () => download(fileUrl(projectId, item.id, { download: true })) : undefined,
    newVersion: kind === 'file' ? () => pickVersionFor(item.id) : undefined,
    rename: () => setRenaming(item.id),
    move: () => setMoving([{ kind, id: item.id, name: item.name }]),
    // Suppr on a row of the selection takes the whole selection.
    trash: () =>
      putInTrash(
        selected.has(`${kind}:${item.id}`) && chosen.length > 1
          ? chosen
          : [{ kind, id: item.id, name: item.name }],
      ),
  })

  return (
    <main
      className="relative flex h-full min-h-0 flex-col"
      aria-labelledby="files-title"
      {...dropHandlers}
    >
      {canEdit ? (
        <TopBarAction>
          <Button
            aria-keyshortcuts={shortcutAria(['D'])}
            onClick={() => picker.current?.click()}
            className="max-sm:hidden"
          >
            <UploadIcon aria-hidden />
            Déposer des fichiers
            <Shortcut keys={['D']} />
          </Button>
        </TopBarAction>
      ) : null}
      <input
        ref={versionPicker}
        type="file"
        hidden
        aria-hidden
        tabIndex={-1}
        onChange={(event) => {
          const fileId = versionFor.current
          const picked = event.target.files?.[0]
          if (fileId && picked) void startUploads([picked], { version: fileId })
          event.target.value = ''
        }}
      />
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        aria-hidden
        tabIndex={-1}
        onChange={(event) => {
          void startUploads([...(event.target.files ?? [])], folderId)
          event.target.value = ''
        }}
      />

      <div className="flex min-h-16 flex-none flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-3 sm:px-6">
        <h1 id="files-title" className="flex min-w-0 items-center gap-1.5 text-lg font-semibold">
          <FilesFolderIcon className="mr-1 size-5 flex-none" />
          <nav aria-label="Dossier ouvert" className="flex min-w-0 items-center gap-1.5">
            {path.length === 0 ? (
              <span>Fichiers</span>
            ) : (
              <button
                type="button"
                onClick={() => open(null)}
                className="rounded-md px-0.5 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                Fichiers
              </button>
            )}
            {path.map((folder, index) => (
              <span key={folder.id} className="flex min-w-0 items-center gap-1.5">
                <ChevronRight aria-hidden className="size-4 flex-none text-subtle" />
                {index === path.length - 1 ? (
                  <span aria-current="location" className="truncate">
                    {folder.name}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => open(folder.id)}
                    className="truncate rounded-md px-0.5 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    {folder.name}
                  </button>
                )}
              </span>
            ))}
          </nav>
        </h1>
        <span className="num text-[13px] text-muted-foreground">
          {counted.length} fichier{counted.length > 1 ? 's' : ''}
          {counted.length > 0 ? ` · ${formatSize(countedSize)}` : ''}
          {here ? '' : ' dans le projet'}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {canEdit ? (
            <Button
              variant="outline"
              size="sm"
              aria-keyshortcuts={shortcutAria(['N'])}
              onClick={() => setCreatingFolder(true)}
            >
              <FolderPlus aria-hidden />
              Nouveau dossier
              <Shortcut keys={['N']} />
            </Button>
          ) : null}
          {canEdit ? (
            <Button
              variant="ghost"
              size="sm"
              nativeButton={false}
              render={
                <Link to="/projets/corbeille" search={{ type: 'fichiers', projet: projectId }} />
              }
            >
              <Trash2 aria-hidden />
              Corbeille
            </Button>
          ) : null}
        </div>
      </div>

      <div className="@container flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-4 pb-6 sm:px-6">
        {folders.length + files.length + pending.length === 0 && !creatingFolder ? (
          <Empty
            className={cn('border border-dashed', dropOn === null && 'border-primary bg-primary/5')}
          >
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <UploadIcon />
              </EmptyMedia>
              <EmptyTitle>{here ? `${here.name} est vide` : 'Aucun fichier'}</EmptyTitle>
              <EmptyDescription>
                {canEdit
                  ? 'Glissez des fichiers ici depuis votre ordinateur, ou choisissez-les.'
                  : 'Rien n’a encore été partagé ici.'}
              </EmptyDescription>
            </EmptyHeader>
            {canEdit ? (
              <EmptyContent>
                <Button onClick={() => picker.current?.click()}>Choisir des fichiers</Button>
              </EmptyContent>
            ) : null}
          </Empty>
        ) : (
          <div
            className={cn(
              'overflow-hidden rounded-2xl border bg-background/70 transition-colors',
              dropOn === null && 'border-primary bg-primary/5',
            )}
          >
            <div className="flex h-9 items-center gap-3 border-b pr-12 pl-3 text-xs text-muted-foreground">
              <Checkbox
                aria-label="Tout sélectionner"
                checked={order.length > 0 && chosen.length === order.length}
                indeterminate={chosen.length > 0 && chosen.length < order.length}
                disabled={order.length === 0}
                onCheckedChange={(checked) =>
                  setSelected(checked ? new Set(order.map((i) => `${i.kind}:${i.id}`)) : new Set())
                }
              />
              <span className="flex-1 pl-[42px]">Nom</span>
              <span className="hidden w-40 @2xl:block">Modifié par</span>
              <span className="hidden w-20 @xl:block">Modifié</span>
              <span className="w-16 text-right">Taille</span>
            </div>
            <ul aria-label={here ? `Contenu de ${here.name}` : 'Fichiers du projet'}>
              {creatingFolder ? (
                <li>
                  <div className="flex min-h-11 items-center gap-3 px-3">
                    <FolderPlus aria-hidden className="size-[18px] text-muted-foreground" />
                    <RenameField
                      name=""
                      label="Nom du dossier"
                      onCancel={() => setCreatingFolder(false)}
                      onDone={(name) => {
                        setCreatingFolder(false)
                        createFolder.mutate({
                          name,
                          parentId: folderId,
                          tempId: `new-${Date.now()}`,
                        })
                      }}
                    />
                  </div>
                </li>
              ) : null}
              {folders.map((folder, index) => (
                <ItemRow
                  key={folder.id}
                  folderId={folder.id}
                  first={index === 0 && !creatingFolder}
                  icon={<FolderIcon folder={folder} />}
                  name={folder.name}
                  details={<FolderDetails count={countIn(folder.id)} />}
                  actions={actionsFor('folder', folder)}
                  renaming={renaming === folder.id}
                  onRenamed={(name) => {
                    setRenaming(null)
                    rename.mutate({ kind: 'folder', id: folder.id, name })
                  }}
                  onCancelRename={() => setRenaming(null)}
                  dropTarget={dropOn === folder.id}
                  select={selectFor('folder', folder)}
                />
              ))}
              {files.map((file, index) => (
                <ItemRow
                  key={file.id}
                  first={index === 0 && folders.length === 0 && !creatingFolder}
                  icon={<FileIcon file={file} />}
                  name={file.name}
                  details={<FileDetails file={file} />}
                  actions={actionsFor('file', file)}
                  renaming={renaming === file.id}
                  onRenamed={(name) => {
                    setRenaming(null)
                    rename.mutate({ kind: 'file', id: file.id, name })
                  }}
                  onCancelRename={() => setRenaming(null)}
                  select={selectFor('file', file)}
                />
              ))}
              {pending.map((upload, index) => (
                <UploadRow
                  key={upload.key}
                  upload={upload}
                  first={index === 0 && folders.length + files.length === 0 && !creatingFolder}
                />
              ))}
            </ul>
          </div>
        )}
        {canEdit && folders.length + files.length > 0 ? (
          <p className="mt-3 text-center text-xs text-subtle">
            Glissez des fichiers depuis votre ordinateur pour les déposer ici, ou sur un dossier.
          </p>
        ) : null}
      </div>

      {dropOn !== undefined ? (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-6 flex justify-center"
        >
          <span className="rounded-full bg-primary px-4 py-1.5 text-sm font-medium text-primary-foreground shadow-lg">
            Déposer dans{' '}
            {dropOn
              ? tree.folders.find((f) => f.id === dropOn)?.name
              : (here?.name ?? 'les fichiers du projet')}
          </span>
        </div>
      ) : null}

      {chosen.length > 0 ? (
        <div
          role="toolbar"
          aria-label="Actions sur la sélection"
          className="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-input bg-secondary py-2 pr-2 pl-4 text-sm whitespace-nowrap shadow-lg md:left-[calc(50%+132px)]"
        >
          <span className="num">
            {chosen.length} sélectionné{chosen.length > 1 ? 's' : ''}
          </span>
          <span aria-hidden className="mx-1 h-5 w-px bg-input" />
          {canEdit ? (
            <Button variant="outline" onClick={() => setMoving(chosen)}>
              <FolderInput aria-hidden />
              Déplacer vers…
            </Button>
          ) : null}
          <Button
            variant="outline"
            disabled={chosenFiles.length === 0}
            onClick={() =>
              // One after the other: browsers drop downloads started at the same instant.
              chosenFiles.forEach((item, index) =>
                setTimeout(
                  () => download(fileUrl(projectId, item.id, { download: true })),
                  index * 400,
                ),
              )
            }
          >
            <Download aria-hidden />
            Télécharger{chosenFiles.length > 1 ? ` (${chosenFiles.length})` : ''}
          </Button>
          {canEdit ? (
            <Button
              variant="outline"
              className="text-destructive-soft"
              aria-keyshortcuts="Delete"
              onClick={() => putInTrash(chosen)}
            >
              <Trash2 aria-hidden />
              Mettre à la corbeille
              <Shortcut keys={['Delete']} />
            </Button>
          ) : null}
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

      <UploadRefusals
        refusals={refused.refusals}
        sent={refused.sent}
        maxFileBytes={tree.limits?.maxFileBytes}
        onClose={() => setRefused({ refusals: [], sent: 0 })}
      />

      <FilePreview
        projectId={projectId}
        file={search.fichier ? (tree.files.find((f) => f.id === search.fichier) ?? null) : null}
        siblings={(() => {
          const open = tree.files.find((f) => f.id === search.fichier)
          return tree.files
            .filter((f) => f.folderId === (open?.folderId ?? null))
            .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
        })()}
        showVersions={seesAllFiles({ orgRole: me.role ?? 'member', projectRole: project.myRole })}
        canEdit={canEdit}
        onOpen={(fileId) => void preview(fileId, true)}
        onNewVersion={pickVersionFor}
        onClose={() => void preview(undefined)}
      />

      <MoveDialog
        item={
          moving
            ? {
                name: moving.length === 1 ? moving[0]!.name : `${moving.length} éléments`,
                currentFolderId: folderId,
                // Never a folder into itself or one of its own.
                excluded: new Set(
                  moving
                    .filter((item) => item.kind === 'folder')
                    .flatMap((item) => [
                      ...subtreeIds(
                        tree.folders.map((f) => ({ ...f, deletedAt: null })),
                        item.id,
                      ),
                    ]),
                ),
              }
            : null
        }
        folders={tree.folders}
        onMove={(to) => {
          if (!moving) return
          setSelected(new Set())
          move.mutate({ items: moving, to })
        }}
        onClose={() => setMoving(null)}
      />
    </main>
  )
}
