import { fr } from '@blocknote/core/locales'
import { useCreateBlockNote } from '@blocknote/react'
import { BlockNoteView } from '@blocknote/shadcn'
import '@blocknote/shadcn/style.css'
import type { DocumentBlock } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import { Field, FieldLabel } from '@repo/ui/components/field'
import { Textarea } from '@repo/ui/components/textarea'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { FileIcon } from '#components/project-files'
import { outlineOf } from '#lib/document-outline'
import {
  specVersionQuery,
  useVersionActions,
  versionFileUrl,
  versionLine,
  versionName,
  type Versions,
} from '#lib/document-versions'
import type { OutlineItem } from '#lib/documents'
import { formatSize } from '#lib/files'

/**
 * A version of the cahier des charges, as it was photographed: read-only. A request still
 * waiting shows its message and, to who decides, the two answers (V and R).
 */
export function SpecVersionView({
  projectId,
  versionId,
  data,
  onOutline,
}: {
  projectId: string
  versionId: string
  data: Versions
  onOutline: (items: OutlineItem[]) => void
}) {
  const { data: version, isError } = useQuery(specVersionQuery(projectId, versionId))
  const rights = data.versions.find((v) => v.id === versionId)

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <Link
          to="/projets/$projectId/cahier-des-charges"
          params={{ projectId }}
          search={{}}
          className="inline-flex w-fit items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft aria-hidden className="size-3.5" />
          Revenir au texte en cours
        </Link>
        <Link
          to="/projets/$projectId/cahier-des-charges"
          params={{ projectId }}
          search={{ comparer: versionId }}
          aria-keyshortcuts="C"
          className="text-[13px] text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          Comparer au texte en cours
        </Link>
      </div>
      {version ? (
        <>
          <section
            aria-label="Version consultée"
            className="flex flex-col gap-3 rounded-xl border bg-card p-4"
          >
            <div>
              <h2 className="text-base font-semibold">{versionName(version)}</h2>
              <p className="text-[13px] text-muted-foreground">{versionLine(version)}</p>
            </div>
            {version.message ? <p className="text-sm">« {version.message} »</p> : null}
            {version.validations
              .filter((v) => v.comment && v.comment !== version.message)
              .map((v) => (
                <p key={v.createdAt} className="text-sm">
                  <span className="text-muted-foreground">
                    {v.approverName ?? 'Ancien membre'} :{' '}
                  </span>
                  {v.comment}
                </p>
              ))}
            {rights?.canDecide ? <Decision projectId={projectId} versionId={versionId} /> : null}
            {rights?.canCancel ? <Withdraw projectId={projectId} versionId={versionId} /> : null}
          </section>
          {version.files.length > 0 ? (
            <section aria-label="Documents de référence de cette version">
              <h2 className="mb-2 text-sm font-semibold">Documents de référence</h2>
              <ul className="flex flex-col gap-1.5">
                {version.files.map((file) => (
                  <li key={file.name + file.version}>
                    {file.fileId ? (
                      <a
                        href={versionFileUrl(projectId, versionId, file.fileId)}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-3 rounded-lg border px-3 py-2 hover:bg-accent"
                      >
                        <FileIcon file={file} />
                        <span className="min-w-0 flex-1 truncate text-sm">{file.name}</span>
                        <span className="num text-xs text-muted-foreground">
                          v{file.version} · {formatSize(file.size)}
                        </span>
                      </a>
                    ) : (
                      <span className="text-sm text-muted-foreground">{file.name} (effacé)</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <FrozenText key={version.id} content={version.content} onOutline={onOutline} />
        </>
      ) : isError ? (
        <p className="text-sm text-muted-foreground">Cette version est introuvable.</p>
      ) : null}
    </div>
  )
}

function Decision({ projectId, versionId }: { projectId: string; versionId: string }) {
  const { decide } = useVersionActions(projectId)
  const [comment, setComment] = useState('')
  const [missing, setMissing] = useState(false)
  const id = useId()

  function answer(decision: 'approve' | 'reject') {
    if (decide.isPending) return
    if (decision === 'reject' && !comment.trim()) {
      setMissing(true)
      document.getElementById(id)?.focus()
      return
    }
    decide.mutate({ versionId, decision, comment })
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, [contenteditable="true"], [role="dialog"]')) return
      const key = event.key.toLowerCase()
      if (key !== 'v' && key !== 'r') return
      event.preventDefault()
      answer(key === 'v' ? 'approve' : 'reject')
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  return (
    <div className="flex flex-col gap-3 border-t pt-3">
      <Field>
        <FieldLabel htmlFor={id}>Commentaire (obligatoire pour refuser)</FieldLabel>
        <Textarea
          id={id}
          value={comment}
          maxLength={2000}
          aria-invalid={missing && !comment.trim()}
          onChange={(event) => setComment(event.target.value)}
        />
      </Field>
      <div className="flex gap-2">
        <Button onClick={() => answer('approve')} disabled={decide.isPending} aria-keyshortcuts="V">
          Valider
        </Button>
        <Button
          variant="outline"
          className="text-destructive"
          onClick={() => answer('reject')}
          disabled={decide.isPending}
          aria-keyshortcuts="R"
        >
          Refuser
        </Button>
      </div>
    </div>
  )
}

function Withdraw({ projectId, versionId }: { projectId: string; versionId: string }) {
  const { cancel } = useVersionActions(projectId)
  return (
    <Button
      variant="ghost"
      size="sm"
      className="self-start text-muted-foreground"
      onClick={() => cancel.mutate(versionId)}
      disabled={cancel.isPending}
    >
      Retirer la demande
    </Button>
  )
}

/** The text of a version, in the editor's own rendering, never editable. */
function FrozenText({
  content,
  onOutline,
}: {
  content: DocumentBlock[]
  onOutline: (items: OutlineItem[]) => void
}) {
  const editor = useCreateBlockNote({
    dictionary: fr,
    initialContent: content.length > 0 ? (content as never) : undefined,
  })
  useEffect(() => onOutline(outlineOf(editor.document)), [editor, onOutline])
  const dark =
    typeof window !== 'undefined' && window.document.documentElement.classList.contains('dark')
  return (
    <div data-testid="document-editor" className="sm:-mx-[54px]">
      <BlockNoteView editor={editor} editable={false} theme={dark ? 'dark' : 'light'} />
    </div>
  )
}
