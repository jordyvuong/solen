import { Button } from '@repo/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { cn } from '@repo/ui/lib/utils'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Link2, X } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'
import { toast } from 'sonner'
import { ProjectFilePicker } from '#components/project-file-picker'
import { FileIcon } from '#components/project-files'
import { UploadRefusals } from '#components/upload-refusals'
import { api, ApiError } from '#lib/api'
import {
  fileLink,
  filesQuery,
  formatSize,
  refusalBeforeUpload,
  taskFilesQuery,
  uploadFile,
  type ProjectFile,
  type Refusal,
} from '#lib/files'
import { errorMessage } from '#lib/messages'
import { PROJECTS_KEY } from '#lib/projects'

/**
 * "Fichiers" of a task (TacheDetail mockup): the files linked to it, a drop zone
 * (kept under Tâches/<RSW-12 Titre>), and a file picked among the project's.
 * Removing one unlinks it; the file stays in the project.
 */
export function TaskFiles({
  projectId,
  taskId,
  canEdit,
}: {
  projectId: string
  taskId: string
  canEdit: boolean
}) {
  const queryClient = useQueryClient()
  const key = taskFilesQuery(projectId, taskId).queryKey
  const { data: files = [] } = useQuery(taskFilesQuery(projectId, taskId))
  const { data: tree } = useQuery({ ...filesQuery(projectId), enabled: canEdit })
  const picker = useRef<HTMLInputElement>(null)
  const [picking, setPicking] = useState(false)
  const [over, setOver] = useState(false)
  const [sending, setSending] = useState<{ name: string; progress: number }[]>([])
  const [refused, setRefused] = useState<{ refusals: Refusal[]; sent: number }>({
    refusals: [],
    sent: 0,
  })

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY, projectId, 'files'] })

  /** Links or unlinks at once; back as it was if the server refuses. */
  const change = useMutation({
    mutationFn: ({ file, linked }: { file: ProjectFile; linked: boolean }) =>
      linked
        ? api(`/projects/${projectId}/tasks/${taskId}/files`, {
            method: 'POST',
            body: { fileId: file.id },
          })
        : api(`/projects/${projectId}/tasks/${taskId}/files/${file.id}`, { method: 'DELETE' }),
    onMutate: async ({ file, linked }) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData(key)
      queryClient.setQueryData(key, (current: ProjectFile[] | undefined) =>
        linked ? [...(current ?? []), file] : (current ?? []).filter((f) => f.id !== file.id),
      )
      return { previous }
    },
    onError: (error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous)
      toast.error(errorMessage(error))
    },
    onSettled: refresh,
  })

  async function send(list: File[]) {
    const refusals: Refusal[] = []
    const accepted = list.filter((file) => {
      const code = refusalBeforeUpload(file, tree?.limits?.maxFileBytes)
      if (code) refusals.push({ name: file.name, size: file.size, code })
      return !code
    })
    let sent = 0
    for (const file of accepted) {
      setSending((current) => [...current, { name: file.name, progress: 0 }])
      try {
        const result = await uploadFile(projectId, file, { task: taskId }, (progress) =>
          setSending((current) =>
            current.map((item) => (item.name === file.name ? { ...item, progress } : item)),
          ),
        )
        sent++
        queryClient.setQueryData(key, (current: ProjectFile[] | undefined) => [
          ...(current ?? []).filter((f) => f.id !== result.id),
          result,
        ])
        if (result.replaced) toast.success(`Version ${result.version} de ${result.name}`)
      } catch (error) {
        if (error instanceof ApiError)
          refusals.push({ name: file.name, size: file.size, code: error.code })
        else
          toast.error(`${file.name} n’a pas pu être déposé`, { description: errorMessage(error) })
      } finally {
        setSending((current) => current.filter((item) => item.name !== file.name))
      }
    }
    if (refusals.length > 0) setRefused({ refusals, sent })
    void refresh()
  }

  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files')

  return (
    <div className="flex flex-col gap-2">
      {files.length > 0 ? (
        <ul aria-label="Fichiers de la tâche" className="flex flex-col gap-1.5">
          {files.map((file) => (
            <li
              key={file.id}
              className="group/file flex items-center gap-2.5 rounded-[10px] border px-2.5 py-2"
            >
              <FileIcon file={file} />
              <Link
                {...fileLink(projectId, file)}
                className="min-w-0 flex-1 outline-none hover:underline focus-visible:underline"
              >
                <span className="block truncate text-[13px] font-medium">{file.name}</span>
                <span className="num block truncate text-xs text-muted-foreground">
                  {formatSize(file.size)}
                  {file.version > 1 ? ` · v${file.version}` : ''} · serveur du client
                </span>
              </Link>
              {canEdit ? (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Retirer ${file.name} de la tâche`}
                  title="Retirer de la tâche (le fichier reste dans le projet)"
                  className="text-muted-foreground opacity-0 group-hover/file:opacity-100 focus-visible:opacity-100 max-md:opacity-100"
                  onClick={() => change.mutate({ file, linked: false })}
                >
                  <X aria-hidden />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {sending.map((item) => (
        <div
          key={item.name}
          className="flex items-center gap-2.5 rounded-[10px] border px-2.5 py-2 text-[13px] text-muted-foreground"
        >
          <FileIcon file={{ name: item.name, contentType: '' }} className="opacity-60" />
          <span className="min-w-0 flex-1 truncate">{item.name}</span>
          <span
            role="progressbar"
            aria-label={`${item.name} : envoi`}
            aria-valuenow={Math.round(item.progress * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-1 w-16 overflow-hidden rounded-full bg-secondary"
          >
            <span
              className="block h-full bg-primary"
              style={{ width: `${Math.max(4, item.progress * 100)}%` }}
            />
          </span>
        </div>
      ))}

      {canEdit ? (
        <>
          <button
            type="button"
            onClick={() => picker.current?.click()}
            onDragOver={(event) => {
              if (!hasFiles(event)) return
              event.preventDefault()
              setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(event) => {
              if (!hasFiles(event)) return
              event.preventDefault()
              setOver(false)
              void send([...event.dataTransfer.files])
            }}
            className={cn(
              'rounded-[10px] border border-dashed p-2 text-center text-xs text-muted-foreground outline-none hover:border-input hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50',
              over && 'border-primary bg-primary/5 text-foreground',
            )}
          >
            Déposez un fichier ici
          </button>
          <Button
            variant="ghost"
            size="sm"
            className="self-start text-muted-foreground"
            onClick={() => setPicking(true)}
          >
            <Link2 aria-hidden />
            Lier un fichier du projet
          </Button>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            aria-hidden
            tabIndex={-1}
            onChange={(event) => {
              void send([...(event.target.files ?? [])])
              event.target.value = ''
            }}
          />
          <Dialog open={picking} onOpenChange={setPicking}>
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>Lier un fichier du projet</DialogTitle>
                <DialogDescription>
                  Il reste à sa place dans les fichiers du projet ; la tâche y mène d’un clic.
                </DialogDescription>
              </DialogHeader>
              <ProjectFilePicker
                projectId={projectId}
                exclude={files.map((file) => file.id)}
                onPick={(file) => {
                  setPicking(false)
                  change.mutate({ file, linked: true })
                }}
              />
            </DialogContent>
          </Dialog>
          <UploadRefusals
            refusals={refused.refusals}
            sent={refused.sent}
            maxFileBytes={tree?.limits?.maxFileBytes}
            onClose={() => setRefused({ refusals: [], sent: 0 })}
          />
        </>
      ) : files.length === 0 ? (
        <p className="text-xs text-muted-foreground">Aucun fichier.</p>
      ) : null}
    </div>
  )
}
