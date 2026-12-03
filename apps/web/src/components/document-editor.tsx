import { fr } from '@blocknote/core/locales'
import { withCollaboration } from '@blocknote/core/yjs'
import { useCreateBlockNote } from '@blocknote/react'
import { BlockNoteView } from '@blocknote/shadcn'
import '@blocknote/shadcn/style.css'
import { presenceColor } from '@repo/core'
import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect } from 'react'
import type { OutlineItem } from '#lib/documents'
import { FRAGMENT, type LiveDocument } from '#lib/live-document'
import { meQuery } from '#lib/session'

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
 * The block editor of a project document (docs/adr/0008-documents.md), working on the
 * live Yjs copy: what is typed reaches the server and the colleagues at once, theirs
 * appears here with their cursor, and two people never overwrite each other. Opens once
 * the server's copy has arrived. The server only lets writers change the document.
 */
export function DocumentEditor({
  live,
  canEdit,
  onOutline,
}: {
  live: LiveDocument
  canEdit: boolean
  /** Told the headings of the document, when it opens and as it changes. */
  onOutline?: (items: OutlineItem[]) => void
}) {
  const { data: me } = useQuery(meQuery)
  const user = me?.user
  const editor = useCreateBlockNote(
    withCollaboration({
      dictionary: fr,
      pasteHandler,
      collaboration: {
        provider: { awareness: live.provider.awareness ?? undefined },
        fragment: live.ydoc.getXmlFragment(FRAGMENT),
        user: {
          id: user?.id ?? 'anonymous',
          name: user?.name ?? 'Quelqu’un',
          color: presenceColor(user?.id ?? 'anonymous'),
        },
        showCursorLabels: 'activity',
      },
    }),
    [live],
  )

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

  const dark =
    typeof window !== 'undefined' && window.document.documentElement.classList.contains('dark')

  return (
    <div data-testid="document-editor" className="min-h-[60vh] sm:-mx-[54px]">
      <BlockNoteView
        editor={editor}
        editable={canEdit}
        theme={dark ? 'dark' : 'light'}
        onChange={publishOutline}
      />
    </div>
  )
}
