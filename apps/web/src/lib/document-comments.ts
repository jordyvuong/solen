import type { CommentAnchor } from '@repo/core'
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from './api'
import { specQuery } from './documents'
import { errorMessage } from './messages'
import type { Person } from './mentions'
import { meQuery } from './session'

// Comments on the cahier des charges (docs/adr/0008-documents.md, decision 14).

export interface CommentView {
  id: string
  authorId: string | null
  authorName: string | null
  authorImage: string | null
  body: string
  /** The names the text mentions with `@`. */
  mentions: string[]
  createdAt: string
  editedAt: string | null
  canEdit: boolean
  canDelete: boolean
  /** Sent, not yet confirmed by the server. */
  pending?: boolean
}

export interface ThreadView {
  id: string
  /** Null: a comment on the whole document. */
  anchor: CommentAnchor | null
  quote: string | null
  createdAt: string
  resolvedAt: string | null
  resolvedByName: string | null
  comments: CommentView[]
}

export type { Person } from './mentions'

export interface CommentsView {
  canComment: boolean
  /** Who a comment can name with `@`. */
  people: Person[]
  /** Oldest first. */
  threads: ThreadView[]
}

/** Under the document's key: `document.comments` (lib/realtime.ts) refreshes it. */
export const commentsKey = (projectId: string) => [...specQuery(projectId).queryKey, 'comments']

export const commentsQuery = (projectId: string) =>
  queryOptions({
    queryKey: commentsKey(projectId),
    queryFn: () => api<CommentsView>(`/projects/${projectId}/spec/comments`),
  })

/** What the page works on: a thread to start, with the passage it is about. */
export interface Draft {
  anchor: CommentAnchor | null
  quote: string | null
}

type Change = {
  [Name in keyof Changes]: { name: Name } & Changes[Name]
}[keyof Changes]

interface Changes {
  start: { draft: Draft; body: string }
  reply: { threadId: string; body: string }
  edit: { threadId: string; commentId: string; body: string }
  remove: { threadId: string; commentId: string }
  resolve: { threadId: string; resolved: boolean }
}

/**
 * Every change of the comments, optimistic: the card is there at once, and gives way to the
 * server's if it refuses (the reason is told).
 */
export function useCommentChange(projectId: string, onStarted?: (threadId: string) => void) {
  const queryClient = useQueryClient()
  const { data: me } = useQuery(meQuery)
  const key = commentsKey(projectId)
  const base = `/projects/${projectId}/spec/comments`

  return useMutation({
    mutationFn: async (change: Change) => {
      switch (change.name) {
        case 'start': {
          const { id } = await api<{ id: string }>(base, {
            method: 'POST',
            body: {
              body: change.body,
              ...(change.draft.anchor && { anchor: change.draft.anchor }),
              ...(change.draft.quote && { quote: change.draft.quote }),
            },
          })
          return id
        }
        case 'reply':
          return api(`${base}/${change.threadId}/replies`, {
            method: 'POST',
            body: { body: change.body },
          })
        case 'edit':
          return api(`${base}/${change.threadId}/comments/${change.commentId}`, {
            method: 'PATCH',
            body: { body: change.body },
          })
        case 'remove':
          return api(`${base}/${change.threadId}/comments/${change.commentId}`, {
            method: 'DELETE',
          })
        case 'resolve':
          return api(`${base}/${change.threadId}/resolution`, {
            method: 'POST',
            body: { resolved: change.resolved },
          })
      }
    },
    onMutate: async (change) => {
      await queryClient.cancelQueries({ queryKey: key })
      const before = queryClient.getQueryData<CommentsView>(key)
      const now = new Date().toISOString()
      const mine = (body: string): CommentView => ({
        id: `pending-${now}`,
        authorId: me?.user.id ?? null,
        authorName: me?.user.name ?? null,
        authorImage: me?.user.image ?? null,
        body,
        mentions: [],
        createdAt: now,
        editedAt: null,
        canEdit: true,
        canDelete: true,
        pending: true,
      })
      queryClient.setQueryData<CommentsView>(key, (view) => {
        if (!view) return view
        const threads = (() => {
          switch (change.name) {
            case 'start':
              return [
                ...view.threads,
                {
                  id: `pending-${now}`,
                  anchor: change.draft.anchor,
                  quote: change.draft.quote,
                  createdAt: now,
                  resolvedAt: null,
                  resolvedByName: null,
                  comments: [mine(change.body)],
                },
              ]
            case 'reply':
              return view.threads.map((thread) =>
                thread.id === change.threadId
                  ? { ...thread, comments: [...thread.comments, mine(change.body)] }
                  : thread,
              )
            case 'edit':
              return view.threads.map((thread) =>
                thread.id === change.threadId
                  ? {
                      ...thread,
                      comments: thread.comments.map((comment) =>
                        comment.id === change.commentId
                          ? { ...comment, body: change.body, editedAt: now }
                          : comment,
                      ),
                    }
                  : thread,
              )
            case 'remove':
              return view.threads
                .map((thread) =>
                  thread.id === change.threadId
                    ? {
                        ...thread,
                        comments: thread.comments.filter(({ id }) => id !== change.commentId),
                      }
                    : thread,
                )
                .filter((thread) => thread.comments.length > 0)
            case 'resolve':
              return view.threads.map((thread) =>
                thread.id === change.threadId
                  ? {
                      ...thread,
                      resolvedAt: change.resolved ? now : null,
                      resolvedByName: change.resolved ? (me?.user.name ?? null) : null,
                    }
                  : thread,
              )
          }
        })()
        return { ...view, threads }
      })
      return { before }
    },
    onError: (error, _change, context) => {
      if (context?.before) queryClient.setQueryData(key, context.before)
      toast.error(errorMessage(error))
    },
    onSuccess: (result, change) => {
      if (change.name === 'start' && typeof result === 'string') onStarted?.(result)
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  })
}

/** Open threads first (in the order of the text), resolved ones after. */
export function sortThreads(
  threads: ThreadView[],
  positions: ReadonlyMap<string, { from: number; to: number } | null>,
) {
  const rank = (thread: ThreadView) => {
    const place = positions.get(thread.id)
    return place
      ? place.from
      : thread.anchor
        ? Number.MAX_SAFE_INTEGER - 1
        : Number.MAX_SAFE_INTEGER
  }
  return [...threads].sort((a, b) => rank(a) - rank(b) || a.createdAt.localeCompare(b.createdAt))
}

/** The count of open discussions, for a button elsewhere. */
export function useOpenComments(projectId: string) {
  const { data } = useQuery(commentsQuery(projectId))
  return data?.threads.filter((thread) => !thread.resolvedAt).length ?? 0
}
