import { canEditFiles, seesAllFiles, subtreeIds, TRASH_RETENTION_DAYS } from '@repo/core'
import { Button } from '@repo/ui/components/button'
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
import { ChevronRight, FolderPlus, RotateCcw, Trash2, Upload as UploadIcon } from 'lucide-react'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import { toast } from 'sonner'
import { FilePreview } from '#components/file-preview'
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
  when,
} from '#lib/files'
import { errorMessage } from '#lib/messages'
import { PROJECTS_KEY, projectQuery } from '#lib/projects'
import { shortcutAria } from '#lib/shortcuts'

interface FilesSearch {
  /** The open folder; the project's root by default. */
  dossier?: string
  corbeille?: true
  /** The file open in the preview. */
  fichier?: string
}

export const Route = createFileRoute('/_app/projets/$projectId_/fichiers')({
  staticData: { title: 'Projets' },
  validateSearch: (search: Record<string, unknown>): FilesSearch => ({
    ...(typeof search.dossier === 'string' && search.dossier ? { dossier: search.dossier } : {}),
    ...(typeof search.fichier === 'string' && search.fichier ? { fichier: search.fichier } : {}),
    ...(search.corbeille === true || search.corbeille === 'true'
      ? { corbeille: true as const }
      : {}),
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
 * anywhere to upload, versions when a name comes back, and a trash. Guests see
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
  const { data: trash } = useQuery({
    ...filesQuery(projectId, true),
    enabled: Boolean(search.corbeille),
  })

  const picker = useRef<HTMLInputElement>(null)
  const [uploads, setUploads] = useState<Upload[]>([])
  const [creatingFolder, setCreatingFolder] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [moving, setMoving] = useState<{ kind: 'file' | 'folder'; id: string } | null>(null)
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
  const move = useFilesChange(
    projectId,
    ({ kind, id, to }: { kind: 'file' | 'folder'; id: string; to: string | null }) =>
      api(`/projects/${projectId}/${kind === 'file' ? 'files' : 'folders'}/${id}`, {
        method: 'PATCH',
        body: kind === 'file' ? { folderId: to } : { parentId: to },
      }),
    (current, { kind, id, to }) =>
      kind === 'file'
        ? {
            ...current,
            files: current.files.map((f) => (f.id === id ? { ...f, folderId: to } : f)),
          }
        : {
            ...current,
            folders: current.folders.map((f) => (f.id === id ? { ...f, parentId: to } : f)),
          },
  )
  const restore = useFilesChange(
    projectId,
    ({ kind, id }: { kind: 'file' | 'folder'; id: string }) =>
      api(`/projects/${projectId}/${kind === 'file' ? 'files' : 'folders'}/${id}/restore`, {
        method: 'POST',
      }),
    (current) => current,
  )
  const trashItem = useFilesChange(
    projectId,
    ({ kind, id }: { kind: 'file' | 'folder'; id: string; name: string }) =>
      api(`/projects/${projectId}/${kind === 'file' ? 'files' : 'folders'}/${id}`, {
        method: 'DELETE',
      }),
    (current, { kind, id }) =>
      kind === 'file'
        ? { ...current, files: current.files.filter((f) => f.id !== id) }
        : { ...current, folders: current.folders.filter((f) => f.id !== id) },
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

  function putInTrash(kind: 'file' | 'folder', item: { id: string; name: string }) {
    trashItem.mutate(
      { kind, id: item.id, name: item.name },
      {
        onSuccess: () =>
          showUndoToast({
            title: kind === 'file' ? 'Fichier mis à la corbeille' : 'Dossier mis à la corbeille',
            description: item.name,
            onUndo: () => restore.mutate({ kind, id: item.id }),
          }),
      },
    )
  }

  /** Uploads one after the other; each row shows its progress, then becomes the file. */
  async function startUploads(files: File[], target: string | null | { version: string }) {
    if (!canEdit || files.length === 0) return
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
        toast.error(`${file.name} n’a pas pu être déposé`, { description: errorMessage(error) })
      } finally {
        setUploads((current) => current.filter((u) => u.key !== upload.key))
      }
    }
    if (sent > 1) toast.success(`${sent} fichiers déposés`)
    void queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY, projectId, 'files'] })
  }

  /** "Déposer une nouvelle version…": the picked file, whatever its name, becomes the next version. */
  const versionFor = useRef<string | null>(null)
  const versionPicker = useRef<HTMLInputElement>(null)
  function pickVersionFor(fileId: string) {
    versionFor.current = fileId
    versionPicker.current?.click()
  }

  // D: upload files, N: new folder (DESIGN.md: each common action has its key).
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return
      if (typing(event.target) || !canEdit || search.corbeille) return
      const key = event.key.toLowerCase()
      if (key === 'd') {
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
  const folders = tree.folders
    .filter((f) => f.parentId === folderId)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
  const files = tree.files
    .filter((f) => f.folderId === folderId)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
  const pending = uploads.filter((u) => u.folderId === folderId)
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
    move: () => setMoving({ kind, id: item.id }),
    trash: () => {
      if (kind === 'folder' && (item as ProjectFolder).kind) {
        toast.error('Les dossiers par défaut du projet restent en place.')
        return
      }
      putInTrash(kind, item)
    },
  })

  const movingItem = moving
    ? moving.kind === 'file'
      ? tree.files.find((f) => f.id === moving.id)
      : tree.folders.find((f) => f.id === moving.id)
    : undefined

  return (
    <main
      className="relative flex h-full min-h-0 flex-col"
      aria-labelledby="files-title"
      {...dropHandlers}
    >
      {canEdit && !search.corbeille ? (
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
          {search.corbeille ? (
            <>
              <button
                type="button"
                onClick={() => navigate({ search: {} })}
                className="rounded-md px-0.5 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                Fichiers
              </button>
              <ChevronRight aria-hidden className="size-4 flex-none text-subtle" />
              <span>Corbeille</span>
            </>
          ) : (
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
          )}
        </h1>
        {!search.corbeille ? (
          <span className="num text-[13px] text-muted-foreground">
            {counted.length} fichier{counted.length > 1 ? 's' : ''}
            {counted.length > 0 ? ` · ${formatSize(countedSize)}` : ''}
            {here ? '' : ' dans le projet'}
          </span>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          {canEdit && !search.corbeille ? (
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
              variant={search.corbeille ? 'secondary' : 'ghost'}
              size="sm"
              aria-pressed={Boolean(search.corbeille)}
              onClick={() => navigate({ search: search.corbeille ? {} : { corbeille: true } })}
            >
              <Trash2 aria-hidden />
              Corbeille
            </Button>
          ) : null}
        </div>
      </div>

      <div className="@container flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-4 pb-6 sm:px-6">
        {search.corbeille ? (
          <TrashList trash={trash} onRestore={(kind, id) => restore.mutate({ kind, id })} />
        ) : folders.length + files.length + pending.length === 0 && !creatingFolder ? (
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
            <div className="flex h-9 items-center gap-3 border-b px-3 pr-12 text-xs text-muted-foreground">
              <span className="flex-1 pl-[30px]">Nom</span>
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
        {canEdit && !search.corbeille && folders.length + files.length > 0 ? (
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
          moving && movingItem
            ? {
                name: movingItem.name,
                currentFolderId:
                  moving.kind === 'file'
                    ? (movingItem as ProjectFile).folderId
                    : (movingItem as ProjectFolder).parentId,
                excluded:
                  moving.kind === 'folder'
                    ? subtreeIds(
                        tree.folders.map((f) => ({ ...f, deletedAt: null })),
                        moving.id,
                      )
                    : new Set(),
              }
            : null
        }
        folders={tree.folders}
        onMove={(to) => moving && move.mutate({ kind: moving.kind, id: moving.id, to })}
        onClose={() => setMoving(null)}
      />
    </main>
  )
}

/** What is in the trash, restorable for TRASH_RETENTION_DAYS. */
function TrashList({
  trash,
  onRestore,
}: {
  trash: FilesTree | undefined
  onRestore: (kind: 'file' | 'folder', id: string) => void
}) {
  if (!trash) return null
  const items = [
    ...trash.folders.map((folder) => ({ kind: 'folder' as const, item: folder })),
    ...trash.files.map((file) => ({ kind: 'file' as const, item: file })),
  ].sort((a, b) => (b.item.deletedAt ?? '').localeCompare(a.item.deletedAt ?? ''))
  if (items.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Trash2 />
          </EmptyMedia>
          <EmptyTitle>La corbeille est vide</EmptyTitle>
          <EmptyDescription>
            Un fichier mis à la corbeille y reste {TRASH_RETENTION_DAYS} jours avant d’être supprimé
            définitivement.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <div className="overflow-hidden rounded-2xl border bg-background/70">
      <ul aria-label="Corbeille">
        {items.map(({ kind, item }, index) => (
          <li
            key={item.id}
            className={cn('flex min-h-12 items-center gap-3 px-3 py-1.5', index > 0 && 'border-t')}
          >
            {kind === 'folder' ? (
              <FolderIcon folder={item as ProjectFolder} />
            ) : (
              <FileIcon file={item as ProjectFile} />
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm">{item.name}</div>
              <div className="text-xs text-muted-foreground">
                Mis à la corbeille
                {item.deletedByName ? ` par ${item.deletedByName}` : ''}
                {item.deletedAt ? ` · ${when(item.deletedAt)}` : ''}
                {item.purgeAt ? ` · supprimé définitivement le ${when(item.purgeAt)}` : ''}
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => onRestore(kind, item.id)}>
              <RotateCcw aria-hidden />
              Restaurer
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}
