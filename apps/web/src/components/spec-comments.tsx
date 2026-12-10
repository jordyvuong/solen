import { Button } from '@repo/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import { cn } from '@repo/ui/lib/utils'
import { useQuery } from '@tanstack/react-query'
import { Check, ChevronDown, MessageSquarePlus, MoreHorizontal, RotateCcw } from 'lucide-react'
import { DOCUMENT_COMMENT_MAX } from '@repo/core'
import { useEffect, useRef, useState } from 'react'
import { CommentBody, CommentBox } from '#components/comment-box'
import { UserAvatar } from '#components/user-avatar'
import type { Place } from '#lib/comment-marks'
import {
  commentsQuery,
  sortThreads,
  useCommentChange,
  type CommentView,
  type Draft,
  type Person,
  type ThreadView,
} from '#lib/document-comments'
import { when } from '#lib/files'

function Message({
  comment,
  people,
  onEdit,
  onDelete,
}: {
  comment: CommentView
  people: Person[]
  onEdit: (body: string) => void
  onDelete: () => void
}) {
  const [editing, setEditing] = useState(false)
  const name = comment.authorName ?? 'Ancien membre'
  return (
    <div className={cn('flex flex-col gap-1.5', comment.pending && 'opacity-60')}>
      <div className="flex items-center gap-2">
        <UserAvatar name={name} image={comment.authorImage} size="sm" />
        <span className="min-w-0 truncate text-[13px] font-semibold">{name}</span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {comment.pending ? 'envoi…' : when(comment.createdAt)}
          {comment.editedAt ? ' · modifié' : ''}
        </span>
        {(comment.canEdit || comment.canDelete) && !comment.pending ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="ml-auto"
                  aria-label={`Actions du commentaire de ${name}`}
                />
              }
            >
              <MoreHorizontal aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuGroup>
                {comment.canEdit ? (
                  <DropdownMenuItem onClick={() => setEditing(true)}>Modifier</DropdownMenuItem>
                ) : null}
                {comment.canDelete ? (
                  <DropdownMenuItem variant="destructive" onClick={onDelete}>
                    Supprimer
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      {editing ? (
        <CommentBox
          limit={DOCUMENT_COMMENT_MAX}
          autoFocus
          people={people}
          label="Modifier le commentaire"
          placeholder=""
          submit="Enregistrer"
          initial={comment.body}
          onSubmit={(body) => {
            setEditing(false)
            if (body !== comment.body) onEdit(body)
          }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <CommentBody text={comment.body} mentions={comment.mentions} />
      )}
    </div>
  )
}

/** The words a thread is about, a click away from their place in the text. */
function Quote({ thread, gone, onGo }: { thread: ThreadView; gone: boolean; onGo: () => void }) {
  if (!thread.anchor) {
    return <p className="text-xs font-medium text-muted-foreground">Tout le document</p>
  }
  const text = thread.quote ?? 'Passage sélectionné'
  if (gone) {
    return (
      <p className="border-l-2 border-border pl-2 text-xs text-muted-foreground">
        <span className="line-clamp-2 line-through decoration-muted-foreground/50">« {text} »</span>
        <span className="mt-0.5 block font-medium">Ce passage a été supprimé du texte</span>
      </p>
    )
  }
  return (
    <button
      type="button"
      onClick={onGo}
      title="Aller au passage"
      className="border-l-2 border-warning pl-2 text-left text-xs text-muted-foreground hover:text-foreground"
    >
      <span className="line-clamp-2">« {text} »</span>
    </button>
  )
}

function ThreadCard({
  thread,
  people,
  canComment,
  active,
  gone,
  onActive,
  projectId,
}: {
  thread: ThreadView
  people: Person[]
  canComment: boolean
  active: boolean
  gone: boolean
  onActive: (id: string | null) => void
  projectId: string
}) {
  const change = useCommentChange(projectId)
  const [replying, setReplying] = useState(false)
  const resolved = Boolean(thread.resolvedAt)
  const pending = thread.id.startsWith('pending-')
  const first = thread.comments[0]

  function go() {
    window.document
      .querySelector(`[data-testid="document-editor"] [data-thread="${CSS.escape(thread.id)}"]`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  return (
    <article
      data-thread-card={thread.id}
      aria-label={`Commentaire de ${first?.authorName ?? 'un ancien membre'}`}
      onMouseEnter={() => onActive(thread.id)}
      onMouseLeave={() => onActive(null)}
      onFocusCapture={() => onActive(thread.id)}
      className={cn(
        'flex flex-col gap-3 rounded-xl border bg-card p-3 text-card-foreground transition-colors',
        active && 'border-foreground/25 bg-accent/30',
        resolved && 'bg-transparent',
      )}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <Quote thread={thread} gone={gone && !resolved} onGo={go} />
        </div>
        {canComment && !pending ? (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={resolved ? 'Rouvrir la discussion' : 'Résoudre la discussion'}
            title={resolved ? 'Rouvrir' : 'Résoudre'}
            onClick={() =>
              change.mutate({ name: 'resolve', threadId: thread.id, resolved: !resolved })
            }
          >
            {resolved ? <RotateCcw aria-hidden /> : <Check aria-hidden />}
          </Button>
        ) : null}
      </div>
      {thread.comments.map((comment) => (
        <Message
          key={comment.id}
          comment={comment}
          people={people}
          onEdit={(body) =>
            change.mutate({ name: 'edit', threadId: thread.id, commentId: comment.id, body })
          }
          onDelete={() =>
            change.mutate({ name: 'remove', threadId: thread.id, commentId: comment.id })
          }
        />
      ))}
      {resolved ? (
        <p className="text-xs text-muted-foreground">
          Résolu{thread.resolvedByName ? ` par ${thread.resolvedByName}` : ''}
        </p>
      ) : canComment && !pending ? (
        replying ? (
          <CommentBox
            limit={DOCUMENT_COMMENT_MAX}
            autoFocus
            people={people}
            label="Votre réponse"
            placeholder="Répondre…"
            submit="Répondre"
            onSubmit={(body) => {
              setReplying(false)
              change.mutate({ name: 'reply', threadId: thread.id, body })
            }}
            onCancel={() => setReplying(false)}
          />
        ) : (
          <button
            type="button"
            onClick={() => setReplying(true)}
            className="rounded-lg border border-dashed px-2.5 py-1.5 text-left text-[13px] text-muted-foreground hover:border-solid hover:text-foreground"
          >
            Répondre…
          </button>
        )
      ) : null}
    </article>
  )
}

/**
 * The comments of the cahier des charges, in the right column (docs/adr/0008-documents.md,
 * decision 14): one card per discussion, in the order of the text, each quoting its passage
 * and lit up with it. A selection to comment opens its box at the top, with the passage.
 */
export function CommentsPanel({
  projectId,
  draft,
  onDraft,
  activeId,
  onActive,
  places,
}: {
  projectId: string
  draft: Draft | null
  onDraft: (draft: Draft | null) => void
  activeId: string | null
  onActive: (id: string | null) => void
  /** Where the passages are in the text now; null until the editor has said. */
  places: ReadonlyMap<string, Place | null> | null
}) {
  const { data } = useQuery(commentsQuery(projectId))
  const [showResolved, setShowResolved] = useState(false)
  const change = useCommentChange(projectId, (id) => onActive(id))
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (draft) box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [draft])
  // A discussion lit up from the text is brought into view here.
  useEffect(() => {
    if (!activeId) return
    window.document
      .querySelector(`[data-thread-card="${CSS.escape(activeId)}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [activeId])

  if (!data) return null
  const { canComment, people } = data
  const sorted = sortThreads(data.threads, places ?? new Map())
  const open = sorted.filter((thread) => !thread.resolvedAt)
  const resolved = sorted.filter((thread) => thread.resolvedAt)
  const card = (thread: ThreadView) => (
    <ThreadCard
      key={thread.id}
      thread={thread}
      projectId={projectId}
      people={people}
      canComment={canComment}
      active={thread.id === activeId}
      gone={Boolean(
        places && thread.anchor && !places.get(thread.id) && !thread.id.startsWith('pending-'),
      )}
      onActive={onActive}
    />
  )

  return (
    <section aria-labelledby="spec-comments" className="flex flex-col gap-3">
      <div className="flex items-center gap-2 px-2.5">
        <h2
          id="spec-comments"
          className="text-[11px] font-semibold tracking-wider text-subtle uppercase"
        >
          Discussions{open.length > 0 ? ` · ${open.length}` : ''}
        </h2>
        {canComment && !draft ? (
          <Button
            variant="ghost"
            size="icon-xs"
            className="ml-auto"
            aria-label="Commenter le document"
            title="Commenter le document entier"
            onClick={() => onDraft({ anchor: null, quote: null })}
          >
            <MessageSquarePlus aria-hidden />
          </Button>
        ) : null}
      </div>
      {draft ? (
        <div ref={box} className="flex flex-col gap-2.5 rounded-xl border bg-card p-3 shadow-sm">
          {draft.quote ? (
            <p className="line-clamp-3 border-l-2 border-warning pl-2 text-xs text-muted-foreground">
              « {draft.quote} »
            </p>
          ) : (
            <p className="text-xs font-medium text-muted-foreground">Tout le document</p>
          )}
          <CommentBox
            limit={DOCUMENT_COMMENT_MAX}
            autoFocus
            people={people}
            label="Votre commentaire"
            placeholder="Écrire un commentaire… @ pour nommer quelqu’un"
            submit="Commenter"
            onSubmit={(body) => {
              change.mutate({ name: 'start', draft, body })
              onDraft(null)
            }}
            onCancel={() => onDraft(null)}
          />
        </div>
      ) : null}
      {open.length === 0 && !draft ? (
        <p className="px-2.5 text-[13px] text-muted-foreground">
          {canComment
            ? 'Sélectionnez un passage du texte pour le commenter.'
            : 'Aucun commentaire en cours.'}
        </p>
      ) : null}
      {open.map(card)}
      {resolved.length > 0 ? (
        <div className="flex flex-col gap-3">
          <button
            type="button"
            aria-expanded={showResolved}
            onClick={() => setShowResolved((current) => !current)}
            className="flex items-center gap-1 px-2.5 text-left text-[13px] text-muted-foreground hover:text-foreground"
          >
            <ChevronDown
              aria-hidden
              className={cn('size-4 transition-transform', !showResolved && '-rotate-90')}
            />
            Résolus · {resolved.length}
          </button>
          {showResolved ? resolved.map(card) : null}
        </div>
      ) : null}
    </section>
  )
}
