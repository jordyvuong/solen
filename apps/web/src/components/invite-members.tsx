import { MAX_INVITATIONS_PER_REQUEST, ORG_ROLES, splitEmails, type OrgRole } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import { Input } from '@repo/ui/components/input'
import { Kbd } from '@repo/ui/components/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '@repo/ui/components/tooltip'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@repo/ui/components/select'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Shortcut } from '#components/shortcut'
import { api } from '#lib/api'
import { shortcutAria } from '#lib/shortcuts'
import { invitationError, membersQuery, ORG_ROLE_HINTS } from '#lib/members'
import { errorMessage, ROLE_LABELS } from '#lib/messages'

const ROLE_ITEMS = ORG_ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }))
const SEND = ['Mod', 'Enter'] as const
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

interface Line {
  key: number
  email: string
  role: OrgRole
  error?: string
}

export interface InviteMembersHandle {
  focus: () => void
}

let nextKey = 0
const line = (email = '', role: OrgRole = 'member'): Line => ({ key: nextKey++, email, role })

/**
 * Invitation form: one line per person, each with its role. Pasting several
 * addresses into a line spreads them over as many lines (same role); Mod Enter
 * sends. Lines the server refuses stay, with the reason.
 */
export const InviteMembers = forwardRef<InviteMembersHandle>(function InviteMembers(_props, ref) {
  const queryClient = useQueryClient()
  const [lines, setLines] = useState<Line[]>(() => [line()])
  const inputs = useRef(new Map<number, HTMLInputElement>())
  const focusLine = (key: number | undefined) =>
    key !== undefined && requestAnimationFrame(() => inputs.current.get(key)?.focus())

  useImperativeHandle(ref, () => ({ focus: () => focusLine(lines[0]?.key) }), [lines])

  const update = (key: number, change: Partial<Line>) =>
    setLines((current) => current.map((l) => (l.key === key ? { ...l, ...change } : l)))

  const send = useMutation({
    mutationFn: (invitations: { email: string; role: OrgRole }[]) =>
      api<{ results: { email: string; error?: string }[] }>('/members/invitations', {
        method: 'POST',
        body: { invitations },
      }),
    // The pending list shows them at once; the server's answer settles each line.
    onMutate: async (invitations) => {
      await queryClient.cancelQueries({ queryKey: membersQuery.queryKey })
      const previous = queryClient.getQueryData(membersQuery.queryKey)
      if (previous) {
        const now = new Date()
        const members = new Set(previous.members.map((m) => m.email.toLowerCase()))
        const fresh = invitations
          .filter((i) => !members.has(i.email))
          .map((i) => ({
            id: `pending-${i.email}`,
            email: i.email,
            role: i.role,
            createdAt: now.toISOString(),
            expiresAt: new Date(now.getTime() + 7 * 86_400_000).toISOString(),
            inviterName: null,
          }))
        const emails = new Set(fresh.map((i) => i.email))
        queryClient.setQueryData(membersQuery.queryKey, {
          ...previous,
          invitations: [...previous.invitations.filter((i) => !emails.has(i.email)), ...fresh],
        })
      }
      return { previous }
    },
    onSuccess: ({ results }) => {
      const refused = new Map(results.filter((r) => r.error).map((r) => [r.email, r.error!]))
      const sent = results.length - refused.size
      setLines((current) => {
        const left = current
          .filter((l) => refused.has(l.email.trim().toLowerCase()))
          .map((l) => ({
            ...l,
            error: invitationError(refused.get(l.email.trim().toLowerCase())!),
          }))
        return left.length > 0 ? left : [line()]
      })
      if (sent > 0) {
        toast.success(sent === 1 ? 'Invitation envoyée' : `${sent} invitations envoyées`, {
          description: 'Chaque lien est valable 7 jours.',
        })
      }
    },
    onError: (error, _invitations, context) => {
      if (context?.previous) queryClient.setQueryData(membersQuery.queryKey, context.previous)
      toast.error(errorMessage(error))
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: membersQuery.queryKey }),
  })

  function submit() {
    const filled = lines.filter((l) => l.email.trim())
    let valid = true
    setLines((current) =>
      current.map((l) => {
        if (!l.email.trim()) return { ...l, error: undefined }
        if (EMAIL.test(l.email.trim())) return { ...l, error: undefined }
        valid = false
        return { ...l, error: 'Adresse e-mail non valide.' }
      }),
    )
    if (!valid || filled.length === 0) {
      if (filled.length === 0) focusLine(lines[0]?.key)
      return
    }
    send.mutate(filled.map((l) => ({ email: l.email.trim().toLowerCase(), role: l.role })))
  }

  function paste(target: Line, text: string) {
    const { emails, invalid } = splitEmails(text)
    if (emails.length + invalid.length <= 1) return false
    setLines((current) => {
      const index = current.findIndex((l) => l.key === target.key)
      const known = new Set(current.map((l) => l.email.trim().toLowerCase()).filter(Boolean))
      const added = [...emails.filter((email) => !known.has(email)), ...invalid].map((email) => ({
        ...line(email, target.role),
        error: EMAIL.test(email) ? undefined : 'Adresse e-mail non valide.',
      }))
      const before = current.slice(0, index)
      const after = current.slice(index + 1).filter((l) => l.email.trim())
      return [...before, ...added, ...after].slice(0, MAX_INVITATIONS_PER_REQUEST)
    })
    return true
  }

  const count = lines.filter((l) => l.email.trim()).length

  return (
    <form
      noValidate
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
          event.preventDefault()
          submit()
        }
      }}
    >
      <ul className="flex flex-col gap-2" aria-label="Personnes à inviter">
        {lines.map((l, index) => {
          const errorId = `invite-error-${l.key}`
          const field = (
            <Input
              ref={(element) => {
                if (element) inputs.current.set(l.key, element)
                else inputs.current.delete(l.key)
              }}
              type="email"
              inputMode="email"
              autoComplete="off"
              spellCheck={false}
              aria-label={`Adresse e-mail ${index + 1}`}
              aria-invalid={l.error ? true : undefined}
              aria-describedby={l.error ? errorId : undefined}
              aria-keyshortcuts={index === 0 ? 'I' : undefined}
              placeholder={
                index === 0
                  ? 'prenom@entreprise.fr, ou plusieurs adresses collées'
                  : 'prenom@entreprise.fr'
              }
              value={l.email}
              className="flex-1"
              onChange={(event) => update(l.key, { email: event.target.value, error: undefined })}
              onPaste={(event) => {
                if (paste(l, event.clipboardData.getData('text'))) event.preventDefault()
              }}
              onKeyDown={(event) => {
                // Enter: a new line under this one (Mod Enter sends).
                if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
                  event.preventDefault()
                  if (!l.email.trim()) return
                  const next = lines[index + 1]
                  if (next) return focusLine(next.key)
                  if (lines.length >= MAX_INVITATIONS_PER_REQUEST) return
                  const added = line('', l.role)
                  setLines((current) => [...current, added])
                  focusLine(added.key)
                } else if (event.key === 'Backspace' && !l.email && lines.length > 1) {
                  event.preventDefault()
                  setLines((current) => current.filter((other) => other.key !== l.key))
                  focusLine(lines[index - 1]?.key ?? lines[index + 1]?.key)
                }
              }}
            />
          )
          return (
            <li key={l.key} className="flex flex-col gap-1">
              <div className="flex items-start gap-2">
                {index === 0 ? (
                  // Second-level help: the shortcut that brings the cursor here.
                  <Tooltip>
                    <TooltipTrigger render={field} />
                    <TooltipContent>
                      Inviter quelqu’un <Kbd>I</Kbd>
                    </TooltipContent>
                  </Tooltip>
                ) : (
                  field
                )}
                <Select
                  items={ROLE_ITEMS}
                  value={l.role}
                  onValueChange={(value) => value && update(l.key, { role: value })}
                >
                  <SelectTrigger
                    aria-label={`Rôle de ${l.email.trim() || `la personne ${index + 1}`}`}
                    className="w-40"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="end" alignItemWithTrigger={false} className="w-80">
                    {ROLE_ITEMS.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        <div className="py-0.5">
                          <div>{item.label}</div>
                          <div className="text-xs whitespace-normal text-muted-foreground">
                            {ORG_ROLE_HINTS[item.value]}
                          </div>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Retirer la ligne ${index + 1}`}
                  disabled={lines.length === 1 && !l.email}
                  onClick={() => {
                    if (lines.length === 1) {
                      update(l.key, { email: '', error: undefined })
                      focusLine(l.key)
                    } else {
                      setLines((current) => current.filter((other) => other.key !== l.key))
                    }
                  }}
                >
                  <X />
                </Button>
              </div>
              {l.error ? (
                <p id={errorId} className="text-[13px] text-destructive-soft">
                  {l.error}
                </p>
              ) : null}
            </li>
          )
        })}
      </ul>
      {/* pr-10: the send button ends under the role, not under the line's ✕. */}
      <div className="flex flex-wrap items-center justify-between gap-3 pr-10">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={lines.length >= MAX_INVITATIONS_PER_REQUEST}
          onClick={() => {
            const added = line('', lines.at(-1)?.role)
            setLines((current) => [...current, added])
            focusLine(added.key)
          }}
        >
          <Plus />
          Ajouter une personne
        </Button>
        <div className="flex items-center gap-3">
          <Button
            type="submit"
            disabled={send.isPending || count === 0}
            aria-keyshortcuts={shortcutAria(SEND)}
          >
            {count > 1 ? `Inviter ${count} personnes` : 'Inviter'}
            <Shortcut keys={SEND} />
          </Button>
        </div>
      </div>
    </form>
  )
})
