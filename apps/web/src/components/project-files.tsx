import { Button } from '@repo/ui/components/button'
import { Checkbox } from '@repo/ui/components/checkbox'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from '@repo/ui/components/context-menu'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import { Input } from '@repo/ui/components/input'
import { cn } from '@repo/ui/lib/utils'
import {
  File,
  FileArchive,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  MoreHorizontal,
  Presentation,
} from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  fileFamily,
  formatSize,
  type FileFamily,
  type ProjectFile,
  type ProjectFolder,
  type Upload,
  when,
} from '#lib/files'

const FAMILY_ICON: Record<FileFamily, typeof File> = {
  image: FileImage,
  pdf: FileText,
  video: FileVideo,
  audio: FileAudio,
  sheet: FileSpreadsheet,
  slides: Presentation,
  text: FileText,
  archive: FileArchive,
  other: File,
}

const FAMILY_COLOR: Record<FileFamily, string> = {
  image: 'text-module-minutes',
  pdf: 'text-destructive-soft',
  video: 'text-module-spec',
  audio: 'text-module-spec',
  sheet: 'text-success',
  slides: 'text-warning-soft',
  text: 'text-module-files',
  archive: 'text-muted-foreground',
  other: 'text-muted-foreground',
}

const fullFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short' })

const BADGE_COLOR: Record<FileFamily, string> = {
  image: 'bg-module-minutes/16 text-module-minutes',
  pdf: 'bg-destructive/16 text-destructive-soft',
  video: 'bg-module-files/14 text-module-files',
  audio: 'bg-module-files/14 text-module-files',
  sheet: 'bg-success/16 text-success-soft',
  slides: 'bg-module-overview/16 text-module-overview',
  text: 'bg-info/16 text-info-soft',
  archive: 'bg-foreground/8 text-foreground-2',
  other: 'bg-foreground/8 text-foreground-2',
}

/** A file's type as a small coloured square with its extension (PDF, PPTX). */
export function FileBadge({ file }: { file: { name: string; contentType: string } }) {
  const dot = file.name.lastIndexOf('.')
  const extension =
    dot > 0
      ? file.name
          .slice(dot + 1)
          .slice(0, 4)
          .toUpperCase()
      : '—'
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-8 flex-none items-center justify-center rounded-lg text-[9px] font-bold tracking-[0.02em]',
        BADGE_COLOR[fileFamily(file)],
      )}
    >
      {extension}
    </span>
  )
}

export function FileIcon({
  file,
  className,
}: {
  file: { name: string; contentType: string }
  className?: string
}) {
  const family = fileFamily(file)
  const Icon = FAMILY_ICON[family]
  return (
    <Icon aria-hidden className={cn('size-[18px] flex-none', FAMILY_COLOR[family], className)} />
  )
}

/**
 * The columns of a row: name, then (wide enough) who changed it, when, and its size. The row's
 * background under the pointer is the whole line's, box and menu included: it is set on it.
 */
const ROW =
  'group/row flex min-h-11 w-full items-center gap-3 px-3 text-left text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring/40'

export interface RowActions {
  canEdit: boolean
  open: () => void
  download?: () => void
  /** Files only: pick any file on the computer as the next version. */
  newVersion?: () => void
  rename: () => void
  move: () => void
  trash: () => void
}

/** The same actions in the "…" menu and on right click. */
function MenuItems({ actions, kind }: { actions: RowActions; kind: 'context' | 'dropdown' }) {
  const Item = kind === 'context' ? ContextMenuItem : DropdownMenuItem
  const Separator = kind === 'context' ? ContextMenuSeparator : DropdownMenuSeparator
  const Shortcut = kind === 'context' ? ContextMenuShortcut : DropdownMenuShortcut
  return (
    <>
      <Item onClick={actions.open}>
        Ouvrir
        <Shortcut>↵</Shortcut>
      </Item>
      {actions.download ? <Item onClick={actions.download}>Télécharger</Item> : null}
      {actions.canEdit ? (
        <>
          <Separator />
          {actions.newVersion ? (
            <Item onClick={actions.newVersion}>
              Déposer une nouvelle version…
              <Shortcut>V</Shortcut>
            </Item>
          ) : null}
          <Item onClick={actions.rename}>
            Renommer
            <Shortcut>F2</Shortcut>
          </Item>
          <Item onClick={actions.move}>Déplacer vers…</Item>
          <Separator />
          <Item variant="destructive" onClick={actions.trash}>
            Mettre à la corbeille
            <Shortcut>Suppr</Shortcut>
          </Item>
        </>
      ) : null}
    </>
  )
}

/**
 * One folder or file of the list: a button that opens it, with its menu on right
 * click and in "…"; F2 renames it, V takes a new version, Suppr puts it in the trash.
 */
export function ItemRow({
  icon,
  name,
  details,
  actions,
  renaming,
  onRenamed,
  onCancelRename,
  dropTarget,
  folderId,
  first,
  select,
}: {
  icon: ReactNode
  name: string
  details: ReactNode
  actions: RowActions
  renaming: boolean
  onRenamed: (name: string) => void
  onCancelRename: () => void
  /** Files dragged from the computer onto this folder: highlighted. */
  dropTarget?: boolean
  /** A folder's row: files dropped on it go into it. */
  folderId?: string
  first: boolean
  /** Its box in a multiple selection (Maj + clic takes a range). */
  select: { checked: boolean; onToggle: (range: boolean) => void }
}) {
  const box = (
    <span className="flex flex-none pl-3">
      <Checkbox
        checked={select.checked}
        aria-label={`Sélectionner ${name}`}
        onClick={(event) => {
          event.preventDefault()
          select.onToggle(event.shiftKey)
        }}
      />
    </span>
  )
  return (
    <li
      data-folder-id={folderId}
      aria-selected={select.checked}
      className={cn(
        !first && 'border-t',
        !renaming && 'hover:bg-foreground/4 has-[button:focus-visible]:bg-foreground/6',
        select.checked && 'bg-primary/6 hover:bg-primary/10',
        dropTarget && 'bg-primary/8 ring-2 ring-primary/40 ring-inset hover:bg-primary/8',
      )}
    >
      {renaming ? (
        <div className="flex items-center">
          {box}
          <div className={ROW}>
            {icon}
            <RenameField name={name} onDone={onRenamed} onCancel={onCancelRename} />
          </div>
        </div>
      ) : (
        <ContextMenu>
          <ContextMenuTrigger
            render={
              <div className="flex items-center pr-2">
                {box}
                <button
                  type="button"
                  className={ROW}
                  onClick={actions.open}
                  onKeyDown={(event) => {
                    if (!actions.canEdit) return
                    if (event.key === 'F2') {
                      event.preventDefault()
                      actions.rename()
                    } else if (event.key.toLowerCase() === 'v' && actions.newVersion) {
                      event.preventDefault()
                      actions.newVersion()
                    } else if (
                      event.key === 'Delete' ||
                      (event.key === 'Backspace' && (event.metaKey || event.ctrlKey))
                    ) {
                      event.preventDefault()
                      actions.trash()
                    }
                  }}
                >
                  {icon}
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  {details}
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Actions sur ${name}`}
                        className="text-muted-foreground pointer-fine:opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 [li:hover_&]:opacity-100"
                      />
                    }
                  >
                    <MoreHorizontal aria-hidden />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    <MenuItems actions={actions} kind="dropdown" />
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            }
          />
          <ContextMenuContent className="w-52">
            <MenuItems actions={actions} kind="context" />
          </ContextMenuContent>
        </ContextMenu>
      )}
    </li>
  )
}

/** Name being edited in place: Entrée keeps it, Échap leaves it as it was. */
export function RenameField({
  name,
  label = 'Nouveau nom',
  onDone,
  onCancel,
}: {
  name: string
  label?: string
  onDone: (name: string) => void
  onCancel: () => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState(name)
  useEffect(() => {
    const input = ref.current
    if (!input) return
    input.focus()
    // The name without its extension is selected, as in a file manager.
    const dot = name.lastIndexOf('.')
    input.setSelectionRange(0, dot > 0 ? dot : name.length)
  }, [name])
  const done = () => {
    const next = value.trim()
    if (next && next !== name) onDone(next)
    else onCancel()
  }
  return (
    <Input
      ref={ref}
      aria-label={label}
      value={value}
      className="h-8 flex-1"
      onChange={(event) => setValue(event.target.value)}
      onBlur={done}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          done()
        } else if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          onCancel()
        }
      }}
    />
  )
}

/** Details on the right of a file row, as columns once the list is wide enough. */
export function FileDetails({ file }: { file: ProjectFile }) {
  return (
    <>
      {file.version > 1 ? (
        <span className="num flex-none rounded-md bg-secondary px-1.5 text-[11px] leading-5 font-medium text-muted-foreground">
          v{file.version}
        </span>
      ) : null}
      <span className="hidden w-40 flex-none truncate text-xs text-muted-foreground @2xl:block">
        {file.updatedByName ?? ''}
      </span>
      <span
        className="num hidden w-20 flex-none text-xs text-muted-foreground @xl:block"
        title={fullFormat.format(new Date(file.updatedAt))}
      >
        {when(file.updatedAt)}
      </span>
      <span className="num w-16 flex-none text-right text-xs text-muted-foreground">
        {formatSize(file.size)}
      </span>
    </>
  )
}

export function FolderDetails({ count }: { count: number }) {
  return (
    <span className="num w-16 flex-none text-right text-xs text-muted-foreground">
      {count === 0 ? 'vide' : `${count} élément${count > 1 ? 's' : ''}`}
    </span>
  )
}

export function FolderIcon({ folder }: { folder: ProjectFolder }) {
  return (
    <Folder
      aria-hidden
      className={cn(
        'size-[18px] flex-none',
        folder.kind ? 'fill-module-files/25 text-module-files' : 'text-muted-foreground',
      )}
    />
  )
}

/** A file on its way up, with its progress. */
export function UploadRow({ upload, first }: { upload: Upload; first: boolean }) {
  return (
    <li className={cn(!first && 'border-t')} aria-label={`Envoi de ${upload.name}`}>
      <div className={ROW}>
        <FileIcon file={{ name: upload.name, contentType: '' }} className="opacity-60" />
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{upload.name}</span>
        <span
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(upload.progress * 100)}
          aria-label={`${upload.name} : envoi`}
          className="h-1 w-24 flex-none overflow-hidden rounded-full bg-secondary"
        >
          <span
            className="block h-full rounded-full bg-primary transition-[width] duration-200"
            style={{ width: `${Math.max(4, upload.progress * 100)}%` }}
          />
        </span>
        <span className="num w-16 flex-none text-right text-xs text-muted-foreground">
          {formatSize(upload.size)}
        </span>
      </div>
    </li>
  )
}

/** Where to move a file or folder: the project's folders, as a tree. */
export function MoveDialog({
  item,
  folders,
  onMove,
  onClose,
}: {
  item: { name: string; currentFolderId: string | null; excluded: Set<string> } | null
  folders: ProjectFolder[]
  onMove: (folderId: string | null) => void
  onClose: () => void
}) {
  const [target, setTarget] = useState<string | null | undefined>(undefined)
  const rows: { folder: ProjectFolder; depth: number }[] = []
  const walk = (parentId: string | null, depth: number) => {
    for (const folder of folders
      .filter((f) => f.parentId === parentId)
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'))) {
      if (item?.excluded.has(folder.id)) continue
      rows.push({ folder, depth })
      walk(folder.id, depth + 1)
    }
  }
  walk(null, 0)
  const choice = target === undefined ? item?.currentFolderId : target

  return (
    <Dialog
      open={item !== null}
      onOpenChange={(open) => {
        if (!open) {
          setTarget(undefined)
          onClose()
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Déplacer « {item?.name} »</DialogTitle>
          <DialogDescription>Choisissez le dossier qui l’accueille.</DialogDescription>
        </DialogHeader>
        <div
          role="radiogroup"
          aria-label="Dossier"
          className="flex max-h-80 flex-col overflow-y-auto rounded-lg border p-1"
        >
          {[{ folder: null, depth: 0 }, ...rows].map(({ folder, depth }) => {
            const value = folder?.id ?? null
            const checked = choice === value
            return (
              <button
                key={value ?? 'root'}
                type="button"
                role="radio"
                aria-checked={checked}
                onClick={() => setTarget(value)}
                className={cn(
                  'flex h-9 items-center gap-2 rounded-md px-2 text-left text-sm outline-none hover:bg-foreground/5 focus-visible:ring-[3px] focus-visible:ring-ring/40',
                  checked && 'bg-secondary font-medium',
                )}
                style={{ paddingLeft: 8 + depth * 18 }}
              >
                {folder ? (
                  <FolderIcon folder={folder} />
                ) : (
                  <Folder aria-hidden className="size-[18px] text-muted-foreground" />
                )}
                <span className="truncate">{folder ? folder.name : 'Racine du projet'}</span>
              </button>
            )
          })}
        </div>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Annuler</DialogClose>
          <Button
            disabled={choice === undefined || choice === item?.currentFolderId}
            onClick={() => {
              if (choice !== undefined) onMove(choice ?? null)
              setTarget(undefined)
              onClose()
            }}
          >
            Déplacer ici
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
