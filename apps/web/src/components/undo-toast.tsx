import { Button } from '@repo/ui/components/button'
import { Kbd } from '@repo/ui/components/kbd'
import { shortcutLabel } from '#lib/shortcuts'
import { Check } from 'lucide-react'
import { toast } from 'sonner'

/** Long enough to change one's mind. */
const UNDO_MS = 10_000

/** Undo toasts on screen, the latest last: Ctrl Z undoes only the latest. */
const pending: { undo: () => void }[] = []

function onKeyDown(event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z') return
  // Ctrl Z in a field undoes the typing, not the action.
  const target = event.target as HTMLElement | null
  if (target?.closest('input, textarea, [contenteditable="true"]')) return
  const latest = pending.at(-1)
  if (!latest) return
  event.preventDefault()
  latest.undo()
}

/**
 * A toast with "Annuler", also reached with Ctrl Z while it shows (DESIGN.md: a
 * reversible action offers to undo). Drawn as in the CreationFin mockup: check,
 * text, a quiet button, and a line running out with the time left. `onUndo` runs once.
 */
export function showUndoToast({
  title,
  description,
  onUndo,
}: {
  title: string
  description?: string
  onUndo: () => void | Promise<void>
}) {
  const entry = {
    undo: () => {
      forget()
      toast.dismiss(id)
      void onUndo()
    },
  }
  const forget = () => {
    const index = pending.indexOf(entry)
    if (index >= 0) pending.splice(index, 1)
    if (pending.length === 0) window.removeEventListener('keydown', onKeyDown)
  }
  if (pending.length === 0) window.addEventListener('keydown', onKeyDown)
  pending.push(entry)

  const id = toast.custom(
    () => (
      <div
        role="status"
        className="relative flex w-[min(100vw-2rem,420px)] items-center gap-3.5 overflow-hidden rounded-xl border border-input bg-secondary py-2.5 pr-2.5 pl-4 text-sm text-foreground shadow-lg"
      >
        <span className="flex size-[18px] flex-none items-center justify-center rounded-full bg-success text-background">
          <Check aria-hidden className="size-3" strokeWidth={3} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-medium">{title}</div>
          {description ? (
            <div className="truncate text-[13px] text-muted-foreground">{description}</div>
          ) : null}
        </div>
        <Button
          variant="outline"
          size="sm"
          className="flex-none gap-2 bg-transparent"
          // Once: a second click finds the entry gone.
          onClick={() => pending.includes(entry) && entry.undo()}
        >
          Annuler
          <Kbd aria-hidden>{shortcutLabel(['Mod', 'Z'])}</Kbd>
        </Button>
        {/* Time left to undo (index.css: paused while hovered, as the toast's timer). */}
        <span
          aria-hidden
          className="undo-countdown absolute inset-x-3 bottom-0 h-0.5 origin-left rounded-full bg-foreground-2/70 motion-reduce:hidden"
          style={{ animationDuration: `${UNDO_MS}ms` }}
        />
      </div>
    ),
    { duration: UNDO_MS, onDismiss: forget, onAutoClose: forget },
  )
}
