import { fr } from '@blocknote/core/locales'
import { withCollaboration } from '@blocknote/core/yjs'
import {
  BasicTextStyleButton,
  BlockTypeSelect,
  blockTypeSelectItems,
  FormattingToolbar,
  FormattingToolbarController,
  getFormattingToolbarItems,
  useBlockNoteEditor,
  useCreateBlockNote,
} from '@blocknote/react'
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

/** In BlockNote's toolbar by default, but left out: Tab and Maj Tab indent, and a
 * specification is not aligned by hand. */
const HIDDEN_TOOLBAR_ITEMS = new Set([
  'textAlignLeftButton',
  'textAlignCenterButton',
  'textAlignRightButton',
  'nestBlockButton',
  'unnestBlockButton',
])

const separator = (key: string) => <span key={key} aria-hidden="true" className="bn-separator" />

/** The bar over a selection: block type, then text styles, then color and link. */
function SelectionToolbar() {
  const editor = useBlockNoteEditor()
  // Three levels of titles are plenty for a specification; no folding ones.
  const blockTypes = blockTypeSelectItems(editor).filter(({ type, props }) => {
    if (type !== 'heading') return true
    return Number(props?.level) <= 3 && !props?.isToggleable
  })
  const items = getFormattingToolbarItems().filter(
    (item) => !HIDDEN_TOOLBAR_ITEMS.has(String(item.key)),
  )
  const after = (key: string, ...added: React.ReactElement[]) => {
    const index = items.findIndex((item) => item.key === key)
    if (index >= 0) items.splice(index + 1, 0, ...added)
  }
  const select = items.findIndex((item) => item.key === 'blockTypeSelect')
  if (select >= 0) items[select] = <BlockTypeSelect key="blockTypeSelect" items={blockTypes} />
  after('blockTypeSelect', separator('separator-type'))
  after(
    'strikeStyleButton',
    <BasicTextStyleButton key="codeStyleButton" basicTextStyle="code" />,
    separator('separator-styles'),
  )
  return <FormattingToolbar>{items}</FormattingToolbar>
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
        formattingToolbar={false}
      >
        <FormattingToolbarController formattingToolbar={SelectionToolbar} />
      </BlockNoteView>
    </div>
  )
}
