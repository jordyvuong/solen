import { canPreview } from '@repo/core'
import { Badge } from '@repo/ui/components/badge'
import { Button } from '@repo/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { Tooltip, TooltipContent, TooltipTrigger } from '@repo/ui/components/tooltip'
import { cn } from '@repo/ui/lib/utils'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Download, RotateCcw, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { FileIcon } from '#components/project-files'
import { Shortcut } from '#components/shortcut'
import { api } from '#lib/api'
import {
  download,
  fileUrl,
  formatSize,
  useFilesChange,
  versionsQuery,
  versionUrl,
  when,
  type ProjectFile,
} from '#lib/files'
import { shortcutAria } from '#lib/shortcuts'

/**
 * A file opened from the list (`?fichier=<id>`): images and PDF shown in the
 * page, anything else offered for download; its versions beside it, each one
 * viewable and restorable. ← and → go to the previous or next file of the folder.
 */
export function FilePreview({
  projectId,
  file,
  siblings,
  showVersions,
  canEdit,
  onOpen,
  onNewVersion,
  onClose,
}: {
  projectId: string
  file: ProjectFile | null
  /** The files of the same folder, in the list's order. */
  siblings: ProjectFile[]
  /** The team and the direction see the history; guests the current file only. */
  showVersions: boolean
  canEdit: boolean
  onOpen: (fileId: string) => void
  /** Pick a file on the computer as this file's next version. */
  onNewVersion: (fileId: string) => void
  onClose: () => void
}) {
  // Kept while the dialog closes, so its content does not vanish mid-animation.
  const [last, setLast] = useState(file)
  if (file && file !== last) setLast(file)
  const shown = file ?? last
  const popup = useRef<HTMLDivElement>(null)
  const index = shown ? siblings.findIndex((sibling) => sibling.id === shown.id) : -1
  const previous = index > 0 ? siblings[index - 1] : undefined
  const next = index >= 0 && index < siblings.length - 1 ? siblings[index + 1] : undefined

  /**
   * Goes to another file. Its preview replaces this one, and the button that had
   * the focus goes with it: the focus comes back to the dialog, so the next
   * arrow still reaches it.
   */
  function go(fileId: string) {
    onOpen(fileId)
    requestAnimationFrame(() => {
      if (!popup.current?.contains(document.activeElement)) popup.current?.focus()
    })
  }

  /** ← and → for the neighbouring files, V for a new version (not while typing). */
  function onKeyDown(event: React.KeyboardEvent) {
    if (!shown || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return
    if ((event.target as HTMLElement).closest('input, textarea, [role="menu"]')) return
    if (event.key === 'ArrowLeft' && previous) {
      event.preventDefault()
      go(previous.id)
    } else if (event.key === 'ArrowRight' && next) {
      event.preventDefault()
      go(next.id)
    } else if (event.key.toLowerCase() === 'v' && canEdit) {
      event.preventDefault()
      onNewVersion(shown.id)
    }
  }

  return (
    <Dialog open={file !== null} onOpenChange={(open) => !open && onClose()}>
      {/* Keys are handled here: the dialog stays while the file inside it changes. */}
      <DialogContent
        ref={popup}
        onKeyDown={onKeyDown}
        className="flex h-[min(88vh,900px)] w-[min(96vw,1200px)] max-w-none flex-col gap-0 p-0 sm:max-w-none"
      >
        {shown ? (
          <Preview
            key={shown.id}
            projectId={projectId}
            file={shown}
            previous={previous}
            next={next}
            showVersions={showVersions}
            canEdit={canEdit}
            onOpen={go}
            onNewVersion={onNewVersion}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function Preview({
  projectId,
  file,
  previous,
  next,
  showVersions,
  canEdit,
  onOpen,
  onNewVersion,
}: {
  projectId: string
  file: ProjectFile
  previous: ProjectFile | undefined
  next: ProjectFile | undefined
  showVersions: boolean
  canEdit: boolean
  onOpen: (fileId: string) => void
  onNewVersion: (fileId: string) => void
}) {
  /** The version shown: the current one unless an older one is picked. */
  const [shown, setShown] = useState<number>(file.version)
  const { data: versions } = useQuery({
    ...versionsQuery(projectId, file.id),
    enabled: showVersions,
  })
  const restore = useFilesChange(
    projectId,
    (number: number) =>
      api<ProjectFile>(`/projects/${projectId}/files/${file.id}/versions/${number}/restore`, {
        method: 'POST',
      }),
    (tree) => tree,
  )

  // Follow the file when a new version arrives (an upload, a restore).
  const [seenVersion, setSeenVersion] = useState(file.version)
  if (seenVersion !== file.version) {
    setSeenVersion(file.version)
    setShown(file.version)
  }

  const version = versions?.find((v) => v.number === shown)
  const current = shown === file.version
  const contentType = version?.contentType ?? file.contentType
  const url = current ? fileUrl(projectId, file.id) : versionUrl(projectId, file.id, shown)
  const downloadUrl = current
    ? fileUrl(projectId, file.id, { download: true })
    : versionUrl(projectId, file.id, shown, { download: true })

  return (
    <>
      <DialogHeader className="flex-none flex-row items-center gap-3 border-b px-4 py-3 pr-14">
        <FileIcon file={file} />
        <div className="min-w-0 flex-1">
          <DialogTitle className="truncate">{file.name}</DialogTitle>
          <DialogDescription className="num">
            {current ? '' : `Version ${shown} · `}
            {formatSize(version?.size ?? file.size)}
            {file.updatedByName && current ? ` · modifié par ${file.updatedByName}` : ''}
            {current ? `, ${when(file.updatedAt)}` : ''}
          </DialogDescription>
        </div>
        <div className="flex items-center gap-1">
          <NavButton
            label="Fichier précédent"
            keyName="ArrowLeft"
            symbol="←"
            disabled={!previous}
            onClick={() => previous && onOpen(previous.id)}
          >
            <ChevronLeft />
          </NavButton>
          <NavButton
            label="Fichier suivant"
            keyName="ArrowRight"
            symbol="→"
            disabled={!next}
            onClick={() => next && onOpen(next.id)}
          >
            <ChevronRight />
          </NavButton>
          {canEdit ? (
            <Button
              variant="outline"
              size="sm"
              className="ml-2"
              aria-keyshortcuts="V"
              onClick={() => onNewVersion(file.id)}
            >
              <Upload aria-hidden />
              Nouvelle version
              <Shortcut keys={['V']} />
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            className="ml-2"
            onClick={() => download(downloadUrl)}
          >
            <Download aria-hidden />
            Télécharger
          </Button>
        </div>
      </DialogHeader>

      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 items-center justify-center bg-background/60 p-4">
          {canPreview(contentType) ? (
            contentType === 'application/pdf' ? (
              <iframe
                key={url}
                src={url}
                title={`Aperçu de ${file.name}`}
                className="size-full rounded-lg border bg-white"
              />
            ) : (
              <img
                key={url}
                src={url}
                alt={`Aperçu de ${file.name}`}
                className="max-h-full max-w-full rounded-md object-contain shadow-sm"
              />
            )
          ) : (
            <div className="flex max-w-sm flex-col items-center gap-3 text-center">
              <FileIcon file={file} className="size-12" />
              <p className="text-sm font-medium">Pas d’aperçu pour ce type de fichier</p>
              <p className="text-[13px] text-muted-foreground">
                Ariane affiche les images et les PDF. Téléchargez-le pour l’ouvrir avec votre
                application.
              </p>
              <Button onClick={() => download(downloadUrl)}>
                <Download aria-hidden />
                Télécharger
              </Button>
            </div>
          )}
        </div>

        {showVersions ? (
          <aside
            aria-labelledby="file-versions"
            className="hidden w-72 flex-none flex-col border-l md:flex"
          >
            <h3 id="file-versions" className="px-4 pt-4 pb-2 text-sm font-medium">
              Versions
            </h3>
            <ol className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-3">
              {(versions ?? []).map((v) => (
                <li key={v.number}>
                  <div
                    className={cn(
                      'group/version flex items-center gap-2 rounded-lg px-2 py-2',
                      v.number === shown ? 'bg-secondary' : 'hover:bg-foreground/4',
                    )}
                  >
                    <button
                      type="button"
                      aria-current={v.number === shown ? 'true' : undefined}
                      onClick={() => setShown(v.number)}
                      className="min-w-0 flex-1 rounded-md text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    >
                      <div className="flex items-center gap-2 text-sm">
                        <span className="num font-medium">Version {v.number}</span>
                        {v.current ? <Badge variant="secondary">Actuelle</Badge> : null}
                      </div>
                      <div className="num truncate text-xs text-muted-foreground">
                        {v.uploadedByName ?? 'Ancien membre'} · {when(v.createdAt)} ·{' '}
                        {formatSize(v.size)}
                      </div>
                    </button>
                    {canEdit && !v.current ? (
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Restaurer la version ${v.number}`}
                              disabled={restore.isPending}
                              onClick={() =>
                                restore.mutate(v.number, {
                                  onSuccess: () =>
                                    toast.success(`Version ${v.number} restaurée`, {
                                      description: `Elle devient la version ${file.version + 1} ; les autres sont conservées.`,
                                    }),
                                })
                              }
                            />
                          }
                        >
                          <RotateCcw aria-hidden />
                        </TooltipTrigger>
                        <TooltipContent>
                          Restaurer : elle devient une nouvelle version
                        </TooltipContent>
                      </Tooltip>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          </aside>
        ) : null}
      </div>
    </>
  )
}

function NavButton({
  label,
  keyName,
  symbol,
  disabled,
  onClick,
  children,
}: {
  label: string
  keyName: string
  symbol: string
  disabled: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            aria-keyshortcuts={shortcutAria([keyName])}
            disabled={disabled}
            onClick={onClick}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>
        {label} <Shortcut keys={[symbol]} className="ml-1 opacity-70" />
      </TooltipContent>
    </Tooltip>
  )
}
