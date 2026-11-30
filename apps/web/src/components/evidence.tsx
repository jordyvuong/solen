import { Button } from '@repo/ui/components/button'
import { Input } from '@repo/ui/components/input'
import { Popover, PopoverContent, PopoverTrigger } from '@repo/ui/components/popover'
import { cn } from '@repo/ui/lib/utils'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  Check,
  File,
  GitPullRequest,
  Link2,
  LoaderCircle,
  Lock,
  Plus,
  TriangleAlert,
  Upload,
} from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { SoonTag } from '#components/app-shell/soon'
import { PickerKeys, ProjectFilePicker } from '#components/project-file-picker'
import { FileIcon } from '#components/project-files'
import { UploadRefusals } from '#components/upload-refusals'
import { ApiError } from '#lib/api'
import { fileLink, filesQuery, refusalBeforeUpload, uploadFile, type Refusal } from '#lib/files'
import { linkOrNull, linkPreviewQuery } from '#lib/links'
import { errorMessage } from '#lib/messages'
import { PROJECTS_KEY, type Criterion, type Evidence } from '#lib/projects'
import { toast } from 'sonner'

/** A criterion's proof, one click away: the link's title (or site), or the file in its folder. */
export function EvidenceChip({
  projectId,
  criterion,
  className = 'max-w-[220px]',
}: {
  projectId: string
  criterion: Criterion
  className?: string
}) {
  const chip = cn(
    'flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs text-foreground-2 hover:border-input',
    className,
  )
  if (criterion.evidenceFile) {
    return (
      <Link
        {...fileLink(projectId, criterion.evidenceFile)}
        aria-label={`Preuve : ${criterion.evidenceFile.name}`}
        className={chip}
      >
        <FileIcon
          file={{ name: criterion.evidenceFile.name, contentType: '' }}
          className="size-3.5"
        />
        <span className="truncate">{criterion.evidenceFile.name}</span>
      </Link>
    )
  }
  if (criterion.evidenceUrl) {
    return (
      <a
        href={criterion.evidenceUrl}
        target="_blank"
        rel="noreferrer"
        title={criterion.evidenceUrl}
        className={chip}
      >
        <Link2 aria-hidden className="size-3.5 flex-none" />
        <span className="truncate">
          {criterion.evidenceTitle ?? new URL(criterion.evidenceUrl).host}
        </span>
      </a>
    )
  }
  return null
}

type Tab = 'file' | 'link'

/**
 * "Ajouter une preuve" (mockup "Preuve"): a file of the project, searched or
 * dropped (kept under Preuves/<phase>), or a link that the server checks and
 * titles. Pull requests come with the GitHub connector. Checks the criterion.
 */
export function EvidencePopover({
  projectId,
  phaseId,
  criterionId,
  onSave,
}: {
  projectId: string
  phaseId: string
  criterionId: string
  onSave: (evidence: Evidence) => void
}) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<Tab>('file')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            className="border-info/60 bg-info/10 text-foreground hover:bg-info/16"
          />
        }
      >
        <Plus aria-hidden />
        Ajouter une preuve
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[400px] gap-0 overflow-hidden p-0">
        <div role="tablist" aria-label="Type de preuve" className="flex gap-0.5 border-b p-1.5">
          {(
            [
              { value: 'file', label: 'Fichier', icon: File },
              { value: 'link', label: 'Lien', icon: Link2 },
            ] as const
          ).map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg text-[13px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-selected:bg-secondary aria-selected:text-foreground"
            >
              <Icon aria-hidden className="size-[15px]" />
              {label}
            </button>
          ))}
          <span
            role="tab"
            aria-disabled="true"
            aria-selected={false}
            className="flex h-8 flex-[1.6] cursor-default items-center justify-center gap-1.5 rounded-lg text-[13px] font-medium whitespace-nowrap text-muted-foreground opacity-60"
          >
            <GitPullRequest aria-hidden className="size-[15px]" />
            Pull request
            <SoonTag className="ml-0" />
          </span>
        </div>
        {tab === 'file' ? (
          <FileTab
            projectId={projectId}
            phaseId={phaseId}
            criterionId={criterionId}
            onPick={(evidence) => {
              onSave(evidence)
              setOpen(false)
            }}
            onDropped={() => setOpen(false)}
          />
        ) : (
          <LinkTab
            onAdd={(evidence) => {
              onSave(evidence)
              setOpen(false)
            }}
          />
        )}
      </PopoverContent>
    </Popover>
  )
}

function FileTab({
  projectId,
  phaseId,
  criterionId,
  onPick,
  onDropped,
}: {
  projectId: string
  phaseId: string
  criterionId: string
  onPick: (evidence: Evidence) => void
  onDropped: () => void
}) {
  const queryClient = useQueryClient()
  const { data: tree } = useQuery(filesQuery(projectId))
  const picker = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [refused, setRefused] = useState<Refusal[]>([])

  /** Dropped as the proof: kept under Preuves/<phase>; the server checks the criterion. */
  async function drop(file: File) {
    const code = refusalBeforeUpload(file, tree?.limits?.maxFileBytes)
    if (code) return setRefused([{ name: file.name, size: file.size, code }])
    setProgress(0)
    try {
      await uploadFile(projectId, file, { evidence: { phaseId, criterionId } }, setProgress)
      toast.success('Preuve ajoutée', { description: file.name })
      onDropped()
    } catch (error) {
      if (error instanceof ApiError)
        setRefused([{ name: file.name, size: file.size, code: error.code }])
      else toast.error(errorMessage(error))
    } finally {
      setProgress(null)
      void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY })
    }
  }

  return (
    <>
      <ProjectFilePicker
        projectId={projectId}
        onPick={(file) =>
          onPick({ file: { id: file.id, name: file.name, folderId: file.folderId } })
        }
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={progress !== null}
              onClick={() => picker.current?.click()}
            >
              <Upload aria-hidden />
              {progress === null ? 'Déposer un fichier' : `Envoi… ${Math.round(progress * 100)} %`}
            </Button>
            <PickerKeys action="ajouter" />
          </>
        }
      />
      <input
        ref={picker}
        type="file"
        hidden
        aria-hidden
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) void drop(file)
          event.target.value = ''
        }}
      />
      <UploadRefusals
        refusals={refused}
        sent={0}
        maxFileBytes={tree?.limits?.maxFileBytes}
        onClose={() => setRefused([])}
      />
    </>
  )
}

/** The address, checked by the server as it is typed, and an optional title. */
function LinkTab({ onAdd }: { onAdd: (evidence: Evidence) => void }) {
  const [input, setInput] = useState('')
  const [title, setTitle] = useState('')
  const [checked, setChecked] = useState('')
  const [error, setError] = useState<string>()
  const addressId = useId()
  const titleId = useId()
  const url = linkOrNull(input)
  // Checked once typing pauses, not at every key.
  useEffect(() => {
    const timer = setTimeout(() => setChecked(url?.toString() ?? ''), 400)
    return () => clearTimeout(timer)
  }, [url])
  const {
    data: preview,
    isFetching,
    error: previewError,
  } = useQuery({
    ...linkPreviewQuery(checked),
    enabled: Boolean(checked),
  })
  const refused = previewError instanceof ApiError && previewError.code === 'invalid_link'

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (!url || refused) {
          setError(
            refused
              ? 'Ce lien mène à une adresse interne : donnez une adresse publique.'
              : 'Un lien commençant par https:// ou http://',
          )
          return
        }
        onAdd({ url: url.toString(), title: title.trim() || preview?.title || null })
      }}
    >
      <div className="flex flex-col gap-3 p-3.5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={addressId} className="text-xs text-foreground-2">
            Adresse
          </label>
          <Input
            id={addressId}
            autoFocus
            placeholder="https://…"
            value={input}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${addressId}-error` : undefined}
            onChange={(event) => {
              setInput(event.target.value)
              setError(undefined)
            }}
          />
          {error ? (
            <p id={`${addressId}-error`} className="text-xs text-destructive-soft">
              {error}
            </p>
          ) : null}
        </div>
        {url ? (
          <div className="flex items-center gap-3 rounded-[10px] border bg-background px-3 py-2.5">
            <span className="flex size-8 flex-none items-center justify-center rounded-lg bg-foreground/8 text-foreground-2">
              <Link2 aria-hidden className="size-[15px]" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium">
                {title.trim() || preview?.title || url.host}
              </div>
              {title.trim() || preview?.title ? (
                <div className="truncate text-xs text-muted-foreground">{url.host}</div>
              ) : null}
            </div>
            <LinkStatus
              checking={isFetching || checked !== url.toString()}
              preview={preview}
              refused={refused}
            />
          </div>
        ) : null}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={titleId} className="text-xs text-foreground-2">
            Titre <span className="text-muted-foreground">· facultatif</span>
          </label>
          <Input
            id={titleId}
            placeholder={preview?.title ?? 'Reprend le titre de la page'}
            value={title}
            maxLength={200}
            onChange={(event) => setTitle(event.target.value)}
          />
        </div>
      </div>
      <div className="flex items-center gap-2.5 border-t bg-background/50 px-3.5 py-2">
        <span className="text-xs text-muted-foreground">Le lien est vérifié avant l’ajout.</span>
        <Button type="submit" size="sm" className="ml-auto" disabled={!url}>
          Ajouter
          <kbd aria-hidden className="text-[11px] opacity-55">
            ↵
          </kbd>
        </Button>
      </div>
    </form>
  )
}

function LinkStatus({
  checking,
  preview,
  refused,
}: {
  checking: boolean
  preview: { status: 'ok' | 'restricted' | 'unreachable' } | undefined
  refused: boolean
}) {
  const item = 'flex flex-none items-center gap-1.5 text-[11px]'
  if (refused) {
    return (
      <span className={cn(item, 'text-destructive-soft')}>
        <TriangleAlert aria-hidden className="size-3.5" />
        Adresse interne
      </span>
    )
  }
  if (checking || !preview) {
    return (
      <span className={cn(item, 'text-muted-foreground')}>
        <LoaderCircle aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />
        Vérification…
      </span>
    )
  }
  if (preview.status === 'ok') {
    return (
      <span className={cn(item, 'text-success-soft')}>
        <span className="flex size-[18px] items-center justify-center rounded-full bg-success">
          <Check aria-hidden className="size-[11px] text-background" strokeWidth={3.5} />
        </span>
        Accessible
      </span>
    )
  }
  if (preview.status === 'restricted') {
    return (
      <span
        className={cn(item, 'text-muted-foreground')}
        title="La page demande une connexion : le valideur devra y avoir accès."
      >
        <Lock aria-hidden className="size-3.5" />
        Accès restreint
      </span>
    )
  }
  return (
    <span
      className={cn(item, 'text-warning-soft')}
      title="Le serveur ne l’a pas atteinte ; elle peut être réservée à votre réseau."
    >
      <TriangleAlert aria-hidden className="size-3.5" />
      Injoignable
    </span>
  )
}
