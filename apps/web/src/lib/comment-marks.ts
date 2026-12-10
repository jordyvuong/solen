import { createExtension } from '@blocknote/core'
import type { CommentAnchor } from '@repo/core'
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state'
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view'
import {
  absolutePositionToRelativePosition,
  relativePositionToAbsolutePosition,
  ySyncPluginKey,
} from 'y-prosemirror'
import * as Y from 'yjs'

// What comments show in the text (docs/adr/0008-documents.md, decision 14): the passages
// they are about are highlighted, with nothing written in the document itself. A passage
// is two Yjs relative positions, which follow the text as people edit around it.

/** Where a passage is in the text now. */
export interface Place {
  from: number
  to: number
}

/** A thread the text should mark. */
export interface MarkedThread {
  id: string
  anchor: CommentAnchor
}

interface SyncState {
  doc: Y.Doc
  type: Y.XmlFragment
  binding?: { mapping: Map<Y.AbstractType<unknown>, unknown> }
}

const syncOf = (state: EditorState) => ySyncPluginKey.getState(state) as SyncState | undefined

/** The anchor of a selection, as positions that stay with the text. */
export function anchorOf(state: EditorState, from: number, to: number): CommentAnchor | null {
  const sync = syncOf(state)
  if (!sync?.binding) return null
  const mapping = sync.binding.mapping as never
  const start = absolutePositionToRelativePosition(from, sync.type, mapping)
  const end = absolutePositionToRelativePosition(to, sync.type, mapping)
  return {
    from: Y.relativePositionToJSON(start) as Record<string, unknown>,
    to: Y.relativePositionToJSON(end) as Record<string, unknown>,
  }
}

/** Where an anchor is now; null when its passage is gone (deleted, or the copy not loaded). */
export function placeOf(state: EditorState, anchor: CommentAnchor): Place | null {
  const sync = syncOf(state)
  if (!sync?.binding) return null
  try {
    const mapping = sync.binding.mapping as never
    const from = relativePositionToAbsolutePosition(
      sync.doc,
      sync.type,
      Y.createRelativePositionFromJSON(anchor.from),
      mapping,
    )
    const to = relativePositionToAbsolutePosition(
      sync.doc,
      sync.type,
      Y.createRelativePositionFromJSON(anchor.to),
      mapping,
    )
    if (from === null || to === null || to <= from) return null
    return { from, to: Math.min(to, state.doc.content.size) }
  } catch {
    return null
  }
}

export interface CommentMarks {
  /** Declare to the editor (`extensions` of `useCreateBlockNote`). */
  extension: ReturnType<ReturnType<typeof createExtension>>
  /** What the highlights call back; set by the editor as the page changes. */
  handlers: Handlers
  /** What to mark now: the threads, the one in focus, a selection being commented. */
  set(next: { threads: MarkedThread[]; activeId: string | null; draft: CommentAnchor | null }): void
}

export interface Handlers {
  /** Where every thread is, whenever that changes (null: its passage is gone). */
  onPlaces: (places: Map<string, Place | null>) => void
  /** A highlight was clicked. */
  onClick: (threadId: string) => void
  /** Ctrl Alt M: true when it started a comment. */
  onShortcut: () => boolean
}

/** The highlights of comments, calling back through `handlers`. */
export function createCommentMarks(): CommentMarks {
  const handlers: Handlers = { onPlaces: () => {}, onClick: () => {}, onShortcut: () => false }
  const key = new PluginKey('commentMarks')
  let threads: MarkedThread[] = []
  let activeId: string | null = null
  let draft: CommentAnchor | null = null
  let view: EditorView | null = null
  let reported = ''

  // Decoding the positions is the costly part and runs on every keystroke, local or remote:
  // done once per editor state (the highlights, the report and a click all ask for it),
  // and again only when the threads change.
  let version = 0
  const known = new WeakMap<EditorState, { version: number; places: Map<string, Place | null> }>()
  function placesOf(state: EditorState) {
    const hit = known.get(state)
    if (hit && hit.version === version) return hit.places
    const places = new Map(threads.map((thread) => [thread.id, placeOf(state, thread.anchor)]))
    known.set(state, { version, places })
    return places
  }

  function report(state: EditorState) {
    const places = placesOf(state)
    const signature = JSON.stringify([...places])
    if (signature === reported) return
    reported = signature
    // Out of the editor's own update: the page re-renders from it.
    queueMicrotask(() => handlers.onPlaces(places))
  }

  const plugin = new Plugin({
    key,
    props: {
      decorations(state) {
        const marks: Decoration[] = []
        for (const [id, place] of placesOf(state)) {
          if (!place) continue
          marks.push(
            Decoration.inline(
              place.from,
              place.to,
              {
                class: `comment-mark${id === activeId ? ' comment-mark-active' : ''}`,
                'data-thread': id,
              },
              { inclusiveStart: false, inclusiveEnd: false },
            ),
          )
        }
        const drafted = draft ? placeOf(state, draft) : null
        if (drafted) {
          marks.push(
            Decoration.inline(drafted.from, drafted.to, {
              class: 'comment-mark comment-mark-active comment-mark-draft',
            }),
          )
        }
        return DecorationSet.create(state.doc, marks)
      },
      handleClick(editorView, position) {
        for (const [id, place] of placesOf(editorView.state)) {
          if (place && position >= place.from && position <= place.to) {
            handlers.onClick(id)
            break
          }
        }
        return false
      },
    },
    view(editorView) {
      view = editorView
      return {
        update: (updated) => report(updated.state),
        destroy: () => {
          view = null
        },
      }
    },
  })

  return {
    handlers,
    extension: createExtension(() => ({
      key: 'commentMarks' as const,
      prosemirrorPlugins: [plugin],
      keyboardShortcuts: { 'Mod-Alt-m': () => handlers.onShortcut() },
    }))(),
    set(next) {
      threads = next.threads
      version += 1
      activeId = next.activeId
      draft = next.draft
      if (!view) return
      // A transaction with no change: the view asks the plugin for its decorations again.
      view.dispatch(view.state.tr.setMeta(key, 'refresh'))
      report(view.state)
    },
  }
}
