import { Button } from '@repo/ui/components/button'
import { Textarea } from '@repo/ui/components/textarea'
import { cn } from '@repo/ui/lib/utils'
import { ArrowUp, AtSign } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { UserAvatar } from '#components/user-avatar'
import type { Person } from '#lib/mentions'
import { shortcutAria, shortcutLabel } from '#lib/shortcuts'

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A comment as written, the names after an `@` standing out. */
export function CommentBody({ text, mentions }: { text: string; mentions: string[] }) {
  const names = [...mentions].sort((a, b) => b.length - a.length)
  const parts =
    names.length === 0
      ? [text]
      : text.split(new RegExp(`(@(?:${names.map(escape).join('|')}))(?![\\p{L}\\p{N}_])`, 'u'))
  return (
    <p className="text-[13px] leading-relaxed break-words whitespace-pre-wrap text-foreground/90">
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <span key={index} className="rounded bg-accent px-1 font-medium text-foreground">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </p>
  )
}

/**
 * Where a comment is written: a box that grows, `@` to name someone of the team, Ctrl
 * Enter to send, Escape to give up.
 */
export function CommentBox({
  people,
  label,
  placeholder,
  submit,
  initial = '',
  autoFocus,
  limit,
  onSubmit,
  onCancel,
}: {
  people: Person[]
  label: string
  placeholder: string
  submit: string
  initial?: string
  autoFocus?: boolean
  /** Longest text accepted. */
  limit: number
  onSubmit: (body: string) => void
  onCancel?: () => void
}) {
  const [value, setValue] = useState(initial)
  const [mention, setMention] = useState<{ start: number; text: string } | null>(null)
  const [index, setIndex] = useState(0)
  const field = useRef<HTMLTextAreaElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const listId = useId()

  useEffect(() => {
    if (!autoFocus) return
    const element = field.current
    element?.focus()
    element?.setSelectionRange(element.value.length, element.value.length)
  }, [autoFocus])

  const options = mention
    ? people
        .filter((person) => person.name.toLowerCase().includes(mention.text.toLowerCase()))
        .slice(0, 5)
    : []
  const open = options.length > 0
  const body = value.trim()
  const send = () => {
    if (!body || body.length > limit) return
    onSubmit(body)
    setValue('')
    setMention(null)
  }

  function read(next: string, caret: number) {
    const found = /(?:^|\s)@([\p{L}\p{N}' -]{0,30})$/u.exec(next.slice(0, caret))
    setMention(found ? { start: caret - found[1]!.length - 1, text: found[1]! } : null)
    setIndex(0)
  }

  function choose(person: Person) {
    if (!mention) return
    const caret = field.current?.selectionStart ?? value.length
    const next = `${value.slice(0, mention.start)}@${person.name} ${value.slice(caret)}`
    const at = mention.start + person.name.length + 2
    setValue(next)
    setMention(null)
    requestAnimationFrame(() => {
      field.current?.focus()
      field.current?.setSelectionRange(at, at)
    })
  }

  return (
    <div className="flex flex-col">
      <div
        ref={frame}
        className="rounded-lg border bg-background/50 transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/40 dark:bg-input/20"
      >
        <Textarea
          ref={field}
          value={value}
          aria-label={label}
          placeholder={placeholder}
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open ? `${listId}-${index}` : undefined}
          aria-autocomplete="list"
          maxLength={limit}
          className="max-h-60 min-h-[52px] resize-none rounded-b-none border-0 bg-transparent px-3 pt-2.5 pb-1 text-[13px] focus-visible:border-0 focus-visible:ring-0 md:text-[13px] dark:bg-transparent"
          onChange={(event) => {
            setValue(event.target.value)
            read(event.target.value, event.target.selectionStart)
          }}
          onKeyUp={(event) => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              read(value, event.currentTarget.selectionStart)
            }
          }}
          onKeyDown={(event) => {
            if (open) {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault()
                const step = event.key === 'ArrowDown' ? 1 : -1
                setIndex((current) => (current + step + options.length) % options.length)
                return
              }
              if (event.key === 'Enter' || event.key === 'Tab') {
                event.preventDefault()
                choose(options[index]!)
                return
              }
              if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                setMention(null)
                return
              }
            }
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              send()
            } else if (event.key === 'Escape') {
              event.preventDefault()
              if (onCancel) onCancel()
              else {
                // Leaves the field without closing what holds it (panel, window).
                event.stopPropagation()
                event.currentTarget.blur()
              }
            }
          }}
        />
        <div className="flex items-center gap-1 px-1.5 pb-1.5">
          {people.length > 0 ? (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Mentionner quelqu’un"
              title="Mentionner quelqu’un"
              className="text-muted-foreground"
              onClick={() => {
                const element = field.current
                if (!element) return
                const at = element.selectionStart
                const before = value.slice(0, at)
                const lead = before === '' || /\s$/.test(before) ? '' : ' '
                const next = `${before}${lead}@${value.slice(at)}`
                setValue(next)
                const caret = at + lead.length + 1
                requestAnimationFrame(() => {
                  element.focus()
                  element.setSelectionRange(caret, caret)
                  read(next, caret)
                })
              }}
            >
              <AtSign aria-hidden />
            </Button>
          ) : null}
          {value.length > limit * 0.9 ? (
            <span className="px-1 text-xs text-muted-foreground tabular-nums">
              {value.length} / {limit}
            </span>
          ) : null}
          <span className="flex-1" />
          {onCancel ? (
            <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={onCancel}>
              Annuler
            </Button>
          ) : null}
          <Button
            size="icon-sm"
            className="rounded-full"
            disabled={!body}
            onClick={send}
            aria-label={submit}
            title={`${submit} (${shortcutLabel(['Mod', 'Enter'])})`}
            aria-keyshortcuts={shortcutAria(['Mod', 'Enter'])}
          >
            <ArrowUp aria-hidden />
          </Button>
        </div>
      </div>
      {open ? (
        <MentionList id={listId} anchor={frame} people={options} index={index} onChoose={choose} />
      ) : null}
    </div>
  )
}

/**
 * The people a `@` offers, as a menu floating over the page: the column scrolls and would
 * cut it. It opens under the box, or above it when there is no room below.
 */
function MentionList({
  id,
  anchor,
  people,
  index,
  onChoose,
}: {
  id: string
  anchor: React.RefObject<HTMLElement | null>
  people: Person[]
  index: number
  onChoose: (person: Person) => void
}) {
  const [place, setPlace] = useState<{
    left: number
    width: number
    top?: number
    bottom?: number
  }>()
  useLayoutEffect(() => {
    function measure() {
      const box = anchor.current?.getBoundingClientRect()
      if (!box) return
      const room = window.innerHeight - box.bottom
      const needed = people.length * 36 + 16
      setPlace(
        room >= needed || room >= box.top
          ? { left: box.left, width: box.width, top: box.bottom + 6 }
          : { left: box.left, width: box.width, bottom: window.innerHeight - box.top + 6 },
      )
    }
    measure()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [anchor, people.length])

  if (!place) return null
  return createPortal(
    <ul
      id={id}
      role="listbox"
      aria-label="Personnes à mentionner"
      style={{ ...place, minWidth: 200 }}
      className="fixed z-[100] overflow-hidden rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg ring-1 ring-foreground/5"
    >
      {people.map((person, position) => (
        <li
          key={person.id}
          id={`${id}-${position}`}
          role="option"
          aria-selected={position === index}
          onMouseDown={(event) => {
            event.preventDefault()
            onChoose(person)
          }}
          className={cn(
            'flex h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2 text-[13px]',
            position === index && 'bg-accent',
          )}
        >
          <UserAvatar name={person.name} image={person.image} size="sm" />
          <span className="truncate">{person.name}</span>
        </li>
      ))}
    </ul>,
    window.document.body,
  )
}
