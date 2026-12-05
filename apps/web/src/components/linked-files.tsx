import { canPreview } from '@repo/core'
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
} from '@repo/ui/components/attachment'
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
  fileUrl,
  filesQuery,
  formatSize,
  refusalBeforeUpload,
  type specFilesQuery,
  type taskFilesQuery,
  uploadFile,
  type ProjectFile,
  type Refusal,
} from '#lib/files'
import { errorMessage } from '#lib/messages'
import { PROJECTS_KEY } from '#lib/projects'

/** The words of a list of linked files, which depend on what they are linked to. */
export interface LinkedFilesText {
  list: string
  dropLabel: string
  linkDescription: string
  remove: (name: string) => string
  removeTitle: string
}

/**
 * Files linked to something of the project (a task, the cahier des charges): the list, a
 * drop zone, and a file picked among the project's. Removing one unlinks it; the file
 * stays in the project.
 */
export function LinkedFiles({
  projectId,
  query,
  path,
  uploadTarget,
  text,
  canEdit,
}: {
  projectId: string
  query: ReturnType<typeof specFilesQuery> | ReturnType<typeof taskFilesQuery>
  /** The API path of the links, e.g. `/projects/:id/tasks/:taskId/files`. */
  path: string
  uploadTarget: Parameters<typeof uploadFile>[2]
  text: LinkedFilesText
  canEdit: boolean
}) {
  const queryClient = useQueryClient()
  const key = query.queryKey
  const { data: files = [] } = useQuery(query)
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
        ? api(path, { method: 'POST', body: { fileId: file.id } })
        : api(`${path}/${file.id}`, { method: 'DELETE' }),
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
        const result = await uploadFile(projectId, file, uploadTarget, (progress) =>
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
        <ul aria-label={text.list} className="flex flex-col gap-1.5">
          {files.map((file) => {
            const image = file.contentType.startsWith('image/') && canPreview(file.contentType)
            return (
              <li key={file.id}>
                <Attachment size="sm" className="w-full">
                  <AttachmentMedia variant={image ? 'image' : 'icon'}>
                    {image ? (
                      <img src={fileUrl(projectId, file.id)} alt="" loading="lazy" />
                    ) : (
                      <FileIcon file={file} />
                    )}
                  </AttachmentMedia>
                  <AttachmentContent>
                    <AttachmentTitle>{file.name}</AttachmentTitle>
                    <AttachmentDescription className="num">
                      {formatSize(file.size)}
                      {file.version > 1 ? ` · v${file.version}` : ''} · serveur du client
                    </AttachmentDescription>
                  </AttachmentContent>
                  {/* The whole row opens it, in its folder, in the preview. */}
                  <AttachmentTrigger
                    render={
                      <Link {...fileLink(projectId, file)} aria-label={`Ouvrir ${file.name}`} />
                    }
                  />
                  {canEdit ? (
                    <AttachmentActions>
                      <AttachmentAction
                        aria-label={text.remove(file.name)}
                        title={text.removeTitle}
                        className="text-muted-foreground"
                        onClick={() => change.mutate({ file, linked: false })}
                      >
                        <X aria-hidden />
                      </AttachmentAction>
                    </AttachmentActions>
                  ) : null}
                </Attachment>
              </li>
            )
          })}
        </ul>
      ) : null}

      {sending.map((item) => (
        <Attachment key={item.name} state="uploading" size="sm" className="w-full">
          <AttachmentMedia>
            <FileIcon file={{ name: item.name, contentType: '' }} />
          </AttachmentMedia>
          <AttachmentContent>
            <AttachmentTitle>{item.name}</AttachmentTitle>
            <AttachmentDescription
              role="progressbar"
              aria-label={`${item.name} : envoi`}
              aria-valuenow={Math.round(item.progress * 100)}
              aria-valuemin={0}
              aria-valuemax={100}
              className="num"
            >
              Envoi… {Math.round(item.progress * 100)} %
            </AttachmentDescription>
          </AttachmentContent>
        </Attachment>
      ))}

      {canEdit ? (
        <>
          <Attachment
            state="idle"
            size="sm"
            className={cn(
              'w-full justify-center text-muted-foreground',
              over && 'border-info bg-info/8 text-foreground',
            )}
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
          >
            <AttachmentContent className="flex-none text-center text-xs">
              Déposez un fichier ici
            </AttachmentContent>
            <AttachmentTrigger
              aria-label={text.dropLabel}
              onClick={() => picker.current?.click()}
            />
          </Attachment>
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
                <DialogDescription>{text.linkDescription}</DialogDescription>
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
