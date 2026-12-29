import { cn } from '@repo/ui/lib/utils'
import { filterSuggestionItems, type BlockNoteEditor } from '@blocknote/core'
import { fr } from '@blocknote/core/locales'
import { withCollaboration } from '@blocknote/core/yjs'
import {
  BasicTextStyleButton,
  BlockTypeSelect,
  blockTypeSelectItems,
  FormattingToolbar,
  FormattingToolbarController,
  getDefaultReactSlashMenuItems,
  getFormattingToolbarItems,
  SuggestionMenuController,
  useBlockNoteEditor,
  useComponentsContext,
  useCreateBlockNote,
} from '@blocknote/react'
import { BlockNoteView } from '@blocknote/shadcn'
import '@blocknote/shadcn/style.css'
import { noteItemsOf, presenceColor, quoteOf, type DocumentBlock, type NoteItem } from '@repo/core'
import { useQuery } from '@tanstack/react-query'
import { Flag, ListChecks, MessageSquarePlus } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useMemo } from 'react'
import { createCommentMarks, anchorOf, type Place } from '#lib/comment-marks'
import type { Draft, ThreadView } from '#lib/document-comments'
import { outlineOf } from '#lib/document-outline'
import type { OutlineItem } from '#lib/documents'
import { FRAGMENT, type LiveDocument } from '#lib/live-document'
import { ADD_LINE_EVENT } from '#lib/meeting-notes'
import { documentSchema, MEETING_ITEM_LABEL } from '#lib/meeting-schema'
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

/** Starts a comment on what is selected; false when nothing is. */
const StartComment = createContext<(() => boolean) | null>(null)

/** The toolbar's « Commenter »: the team only (the context is absent for readers). */
function CommentButton() {
  const Components = useComponentsContext()
  const start = useContext(StartComment)
  if (!Components || !start) return null
  return (
    <Components.FormattingToolbar.Button
      className="bn-button"
      label="Commenter"
      mainTooltip="Commenter (Ctrl Alt M)"
      icon={<MessageSquarePlus size={16} />}
      onClick={start}
    />
  )
}

/**
 * The notes of a meeting (ADR 0009, point 2): a line is marked as a decision or an action,
 * and the server keeps a row for each. Told the items written, as they are typed.
 */
export interface MeetingNotes {
  onItems: (items: NoteItem[]) => void
}

/** Whether the document is a meeting's notes: its blocks and buttons appear. */
const InMeeting = createContext(false)

type Kind = keyof typeof MEETING_ITEM_LABEL
const KINDS = [
  { kind: 'decision', Icon: Flag, keys: 'Ctrl Alt D' },
  { kind: 'action', Icon: ListChecks, keys: 'Ctrl Alt A' },
] as const

type NotesEditor = BlockNoteEditor<
  typeof documentSchema.blockSchema,
  typeof documentSchema.inlineContentSchema,
  typeof documentSchema.styleSchema
>

/** Marks the line the cursor is in as a decision or an action; the same again takes the mark off. */
function markLine(editor: NotesEditor, kind: Kind) {
  const block = editor.getTextCursorPosition().block
  editor.updateBlock(block, { type: block.type === kind ? 'paragraph' : kind })
  editor.focus()
}

const isEmptyLine = (block: { content?: unknown }) =>
  !Array.isArray(block.content) || block.content.length === 0

const separator = (key: string) => <span key={key} aria-hidden="true" className="bn-separator" />

/** The bar over a selection: block type, then text styles, then color and link. */
function SelectionToolbar() {
  const editor = useBlockNoteEditor()
  const inMeeting = useContext(InMeeting)
  // Three levels of titles are plenty for a specification; no folding ones.
  const blockTypes = blockTypeSelectItems(editor).filter(({ type, props }) => {
    if (type !== 'heading') return true
    return Number(props?.level) <= 3 && !props?.isToggleable
  })
  if (inMeeting) {
    for (const { kind, Icon } of KINDS) {
      blockTypes.push({
        name: MEETING_ITEM_LABEL[kind].name,
        type: kind,
        icon: Icon,
      })
    }
  }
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
  items.push(separator('separator-comment'), <CommentButton key="commentButton" />)
  return <FormattingToolbar>{items}</FormattingToolbar>
}

/** What the editor needs of the comments: to mark their passages, and to start one. */
export interface EditorComments {
  canComment: boolean
  threads: ThreadView[]
  /** The thread in focus, its passage stronger. */
  activeId: string | null
  /** A selection being commented, marked while the box is open. */
  draft: Draft | null
  onActive: (threadId: string | null) => void
  onStart: (draft: Draft) => void
  /** Where each thread is in the text, as it changes (null: its passage is gone). */
  onPlaces: (places: Map<string, Place | null>) => void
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
  comments,
  meeting,
  fill,
}: {
  live: LiveDocument
  canEdit: boolean
  /** Told the headings of the document, when it opens and as it changes. */
  onOutline?: (items: OutlineItem[]) => void
  comments?: EditorComments
  /** A meeting's notes: lines can be marked as decisions and actions. */
  meeting?: MeetingNotes
  /** Takes the height left by what surrounds it: a click anywhere below the text writes. */
  fill?: boolean
}) {
  const { data: me } = useQuery(meQuery)
  const user = me?.user
  // A new copy of the document is a new editor, and new highlights.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const marks = useMemo(() => createCommentMarks(), [live])
  const editor = useCreateBlockNote(
    withCollaboration({
      schema: documentSchema,
      dictionary: fr,
      pasteHandler,
      extensions: [marks.extension],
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

  const canComment = Boolean(canEdit && comments?.canComment)
  /** Comments on what is selected; false when nothing is. */
  const start = () => {
    if (!canComment) return false
    const { selection, doc } = editor.prosemirrorState
    if (selection.empty) return false
    const anchor = anchorOf(editor.prosemirrorState, selection.from, selection.to)
    if (!anchor) return false
    comments?.onStart({
      anchor,
      quote: quoteOf(doc.textBetween(selection.from, selection.to, ' ')) || null,
    })
    return true
  }
  useEffect(() => {
    Object.assign(marks.handlers, {
      onPlaces: (places: Map<string, Place | null>) => comments?.onPlaces(places),
      onClick: (id: string) => comments?.onActive(id),
      onShortcut: start,
    })
  })

  const threads = comments?.threads
  const activeId = comments?.activeId ?? null
  const draft = comments?.draft?.anchor ?? null
  useEffect(() => {
    marks.set({
      threads: (threads ?? []).flatMap((thread) =>
        thread.anchor && !thread.resolvedAt ? [{ id: thread.id, anchor: thread.anchor }] : [],
      ),
      activeId,
      draft,
    })
  }, [marks, threads, activeId, draft])

  const publishOutline = useCallback(
    () => onOutline?.(outlineOf(editor.document)),
    [editor, onOutline],
  )
  useEffect(publishOutline, [publishOutline])

  // The callback, not `meeting`: callers build that object at each render.
  const onItems = meeting?.onItems
  const publishItems = useCallback(
    () => onItems?.(noteItemsOf(editor.document as unknown as DocumentBlock[])),
    [editor, onItems],
  )
  useEffect(publishItems, [publishItems])
  const inMeeting = Boolean(meeting && canEdit)
  // Keys D and A, from outside the notes: a new line of that kind at the end, ready to write.
  useEffect(() => {
    if (!inMeeting) return
    const add = (event: Event) => {
      const kind = (event as CustomEvent<Kind>).detail
      const last = editor.document[editor.document.length - 1]
      if (!last) return
      const target =
        last.type === 'paragraph' && isEmptyLine(last)
          ? (editor.updateBlock(last, { type: kind }), last)
          : editor.insertBlocks([{ type: kind }], last, 'after')[0]
      if (target) editor.setTextCursorPosition(target, 'end')
      editor.focus()
    }
    window.addEventListener(ADD_LINE_EVENT, add)
    return () => window.removeEventListener(ADD_LINE_EVENT, add)
  }, [editor, inMeeting])

  /** The "/" menu: the usual blocks, and in a meeting the two marks. */
  const slashItems = async (query: string) =>
    filterSuggestionItems(
      [
        ...getDefaultReactSlashMenuItems(editor),
        ...KINDS.map(({ kind, Icon }) => ({
          title: MEETING_ITEM_LABEL[kind].name,
          aliases: [kind, kind === 'decision' ? 'decision' : 'tache', 'reunion'],
          group: 'Réunion',
          subtext:
            kind === 'decision'
              ? 'Cette ligne est une décision'
              : 'Cette ligne est une action à faire',
          icon: <Icon size={18} />,
          onItemClick: () => markLine(editor, kind),
        })),
      ],
      query,
    )

  const dark =
    typeof window !== 'undefined' && window.document.documentElement.classList.contains('dark')

  return (
    <div
      data-testid="document-editor"
      className={cn(
        'sm:-mx-[54px]',
        fill
          ? 'flex flex-1 flex-col max-sm:[&_.bn-editor]:px-0! [&_.bn-container]:flex [&_.bn-container]:flex-1 [&_.bn-container]:flex-col [&_.bn-editor]:flex-1'
          : 'min-h-[60vh]',
      )}
    >
      <BlockNoteView
        editor={editor}
        editable={canEdit}
        theme={dark ? 'dark' : 'light'}
        onChange={() => {
          publishOutline()
          publishItems()
        }}
        formattingToolbar={false}
        slashMenu={!inMeeting}
        onKeyDownCapture={(event) => {
          if (!inMeeting) return
          // Enter on an empty marked line goes back to plain text, instead of marking another.
          if (event.key === 'Enter' && !event.shiftKey) {
            const block = editor.getTextCursorPosition().block
            if ((block.type === 'decision' || block.type === 'action') && isEmptyLine(block)) {
              event.preventDefault()
              editor.updateBlock(block, { type: 'paragraph' })
            }
            return
          }
          // Ctrl Alt D / Ctrl Alt A (Cmd Alt on a Mac), as Ctrl Alt M comments.
          if (!(event.ctrlKey || event.metaKey) || !event.altKey) return
          const kind = event.code === 'KeyD' ? 'decision' : event.code === 'KeyA' ? 'action' : null
          if (!kind) return
          event.preventDefault()
          markLine(editor, kind)
        }}
      >
        <InMeeting.Provider value={inMeeting}>
          <StartComment.Provider value={canComment ? start : null}>
            <FormattingToolbarController formattingToolbar={SelectionToolbar} />
          </StartComment.Provider>
          {inMeeting ? (
            <SuggestionMenuController triggerCharacter="/" getItems={slashItems} />
          ) : null}
        </InMeeting.Provider>
      </BlockNoteView>
    </div>
  )
}
