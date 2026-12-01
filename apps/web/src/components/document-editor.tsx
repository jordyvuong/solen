import type { DocumentBlock } from '@repo/core'
import { fr } from '@blocknote/core/locales'
import type { PartialBlock } from '@blocknote/core'
import { useCreateBlockNote } from '@blocknote/react'
import { BlockNoteView } from '@blocknote/shadcn'
import '@blocknote/shadcn/style.css'
import { Alert, AlertDescription } from '@repo/ui/components/alert'
import { Button } from '@repo/ui/components/button'
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  DocumentChangedError,
  saveDocument,
  type OutlineItem,
  type SaveState,
  specQuery,
  type ProjectDocument,
  type SpecView,
} from '#lib/documents'

/** Wait this long after the last keystroke before saving. */
const SAVE_DELAY_MS = 1000
/** After a failed save (offline, server down), try again this often. */
const RETRY_MS = 5000

/** BlockNote needs at least one block to start from. */
const blocksOf = (content: DocumentBlock[]) =>
  (content.length > 0 ? content : undefined) as PartialBlock[] | undefined

/** What a code editor says about the text it copied (VS Code: `{"mode":"markdown",…}`). */
function copiedLanguage(event: ClipboardEvent) {
  try {
    const data = event.clipboardData?.getData('vscode-editor-data')
    return data ? (JSON.parse(data) as { mode?: string }).mode : undefined
  } catch {
    return undefined
  }
}

/**
 * Pasting. Markdown copied from a code editor arrives as plain text flagged as code, and
 * BlockNote would keep it as a code block: here it is a document, so it becomes headings,
 * lists, tables and emphasis. Plain text is read as markdown too; real code stays code.
 */
const pasteHandler: NonNullable<Parameters<typeof useCreateBlockNote>[0]>['pasteHandler'] = ({
  event,
  editor,
  defaultPasteHandler,
}) => {
  const text = event.clipboardData?.getData('text/plain')
  const mode = copiedLanguage(event)
  if (text && (mode === 'markdown' || mode === 'plaintext')) {
    editor.pasteMarkdown(text)
    return true
  }
  return defaultPasteHandler({ prioritizeMarkdownOverHTML: true, plainTextAsMarkdown: true })
}

/**
 * The block editor of a project document (docs/adr/0008-documents.md). It saves by
 * itself a second after the last keystroke, when the field loses focus and when the
 * page closes. A save made on an older revision is refused by the server: then nothing
 * is overwritten, and the person chooses between their text and the other one.
 */
export function DocumentEditor({
  projectId,
  document: doc,
  canEdit,
  onState,
  onOutline,
}: {
  projectId: string
  document: ProjectDocument
  canEdit: boolean
  /** Told at each change of the save state (the page shows it in its bar). */
  onState?: (state: SaveState) => void
  /** Told the headings of the document, when it opens and as it changes. */
  onOutline?: (items: OutlineItem[]) => void
}) {
  const queryClient = useQueryClient()
  const editor = useCreateBlockNote({
    dictionary: fr,
    initialContent: blocksOf(doc.content),
    pasteHandler,
  })

  const revision = useRef(doc.revision)
  const dirty = useRef(false)
  const saving = useRef(false)
  const again = useRef(false)
  /** Set while a conflict waits for an answer: no save goes out. */
  const blocked = useRef(false)
  /** Set while the editor is filled from the server: that is not a keystroke. */
  const applying = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [state, setState] = useState<SaveState>('saved')
  const [conflict, setConflict] = useState<ProjectDocument | null>(null)

  useEffect(() => onState?.(state), [state, onState])

  const publishOutline = useCallback(() => {
    onOutline?.(
      editor.document.flatMap((block) => {
        if (block.type !== 'heading') return []
        const text = (block.content as { type: string; text?: string }[])
          .map((part) => (part.type === 'text' ? (part.text ?? '') : ''))
          .join('')
          .trim()
        return text ? [{ id: block.id, text, level: Number(block.props.level) }] : []
      }),
    )
  }, [editor, onOutline])
  useEffect(publishOutline, [publishOutline])

  const flush = useCallback(
    async function run({ keepalive = false } = {}): Promise<void> {
      clearTimeout(timer.current)
      if (!dirty.current || blocked.current) return
      if (saving.current) {
        again.current = true
        return
      }
      saving.current = true
      dirty.current = false
      setState('saving')
      try {
        const saved = await saveDocument(
          projectId,
          doc.id,
          { revision: revision.current, content: editor.document as unknown as DocumentBlock[] },
          { keepalive },
        )
        revision.current = saved.revision
        queryClient.setQueryData<SpecView>(specQuery(projectId).queryKey, (current) =>
          current ? { ...current, document: saved } : current,
        )
        saving.current = false
        if (dirty.current || again.current) {
          again.current = false
          void run()
        } else {
          setState('saved')
        }
      } catch (error) {
        saving.current = false
        // What was being saved is still unsaved.
        dirty.current = true
        if (error instanceof DocumentChangedError) {
          blocked.current = true
          setConflict(error.current)
          setState('conflict')
        } else {
          setState('offline')
          timer.current = setTimeout(() => void run(), RETRY_MS)
        }
      }
    },
    [editor, projectId, doc.id, queryClient],
  )

  /** Puts the server's version in the editor, dropping what was typed. */
  const adopt = useCallback(
    (remote: ProjectDocument) => {
      clearTimeout(timer.current)
      applying.current = true
      editor.replaceBlocks(
        editor.document,
        (remote.content.length > 0 ? remote.content : [{ type: 'paragraph' }]) as PartialBlock[],
      )
      revision.current = remote.revision
      dirty.current = false
      blocked.current = false
      setConflict(null)
      setState('saved')
      // The change events of the replacement are delivered before this runs.
      setTimeout(() => {
        applying.current = false
      }, 0)
    },
    [editor],
  )

  // A colleague saved while this one is open: take it at once if nothing is typed here,
  // else warn before the next save fails.
  useEffect(() => {
    if (doc.revision <= revision.current || saving.current || blocked.current) return
    if (!dirty.current) {
      adopt(doc)
    } else {
      clearTimeout(timer.current)
      blocked.current = true
      setConflict(doc)
      setState('conflict')
    }
  }, [doc, adopt])

  // Closing the tab, or leaving the page: what is typed goes out first.
  useEffect(() => {
    const leave = () => void flush({ keepalive: true })
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      void flush()
      clearTimeout(timer.current)
    }
  }, [flush])

  function onChange() {
    publishOutline()
    if (!canEdit || applying.current) return
    dirty.current = true
    if (blocked.current) return
    setState('dirty')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS)
  }

  function keepMine() {
    if (!conflict) return
    revision.current = conflict.revision
    blocked.current = false
    setConflict(null)
    void flush()
  }

  const dark =
    typeof window !== 'undefined' && window.document.documentElement.classList.contains('dark')

  return (
    <div className="flex flex-col gap-4">
      {conflict ? (
        // Stays in view while the text scrolls under it; the opaque backing hides that text.
        <div className="sticky top-3 z-10 rounded-lg bg-background">
          <Alert variant="warning" role="alert">
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              <span>
                {conflict.updatedByName ?? 'Quelqu’un d’autre'} a modifié ce document pendant que
                vous l’écriviez. Votre dernière modification n’est pas enregistrée.
              </span>
              <span className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => adopt(conflict)}>
                  Voir sa version
                </Button>
                <Button size="sm" variant="outline" onClick={keepMine}>
                  Garder mon texte
                </Button>
              </span>
            </AlertDescription>
          </Alert>
        </div>
      ) : null}
      <div
        onBlur={() => void flush()}
        data-testid="document-editor"
        className="min-h-[60vh] sm:-mx-[54px]"
      >
        <BlockNoteView
          editor={editor}
          editable={canEdit}
          theme={dark ? 'dark' : 'light'}
          onChange={onChange}
        />
      </div>
    </div>
  )
}
