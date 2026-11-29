import { ORG_ROLES, type OrgRole } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@repo/ui/components/select'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { Mail, MoreHorizontal } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { InviteMembers, type InviteMembersHandle } from '#components/invite-members'
import { RemoveMemberDialog } from '#components/remove-member-dialog'
import {
  SettingsBlock,
  SettingsHeader,
  SettingsLayout,
  SettingsRow,
  SettingsSection,
} from '#components/settings'
import { UserAvatar } from '#components/user-avatar'
import { api } from '#lib/api'
import {
  membersQuery,
  ORG_ROLE_HINTS,
  useMembersChange,
  type OrgMember,
  type PendingInvitation,
} from '#lib/members'
import { ofName, ROLE_LABELS } from '#lib/messages'

const ROLE_ITEMS = ORG_ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }))
const dateFormat = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})
const shortDate = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })

interface MembersSearch {
  /** Opened from Ctrl K "Inviter des personnes": the first address field takes focus. */
  inviter?: true
}

export const Route = createFileRoute('/_app/parametres_/membres')({
  staticData: { title: 'Paramètres' },
  validateSearch: (search: Record<string, unknown>): MembersSearch =>
    search.inviter === true || search.inviter === 'true' ? { inviter: true } : {},
  beforeLoad: ({ context }) => {
    if (context.me.role !== 'admin') throw redirect({ to: '/' })
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(membersQuery),
  head: () => ({ meta: [{ title: 'Membres · Paramètres · Ariane' }] }),
  component: MembersSettings,
})

function typing(target: EventTarget | null) {
  const element = target as HTMLElement | null
  return Boolean(
    element?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]'),
  )
}

/** Who is in the organization, with which role; invitations and removals (admins only). */
function MembersSettings() {
  const { me } = Route.useRouteContext()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data } = useQuery(membersQuery)
  const invite = useRef<InviteMembersHandle>(null)
  const [removing, setRemoving] = useState<OrgMember | null>(null)

  useEffect(() => {
    if (!search.inviter) return
    invite.current?.focus()
    void navigate({ search: {}, replace: true })
  }, [search.inviter, navigate])

  // I: invite someone.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return
      if (typing(event.target) || event.key.toLowerCase() !== 'i') return
      event.preventDefault()
      invite.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const changeRole = useMembersChange(
    ({ userId, role }: { userId: string; role: OrgRole }) =>
      api(`/members/${userId}`, { method: 'PATCH', body: { role } }),
    (current, { userId, role }) => ({
      ...current,
      members: current.members.map((m) => (m.userId === userId ? { ...m, role } : m)),
    }),
  )
  const cancel = useMembersChange(
    (invitation: PendingInvitation) =>
      api(`/members/invitations/${invitation.id}`, { method: 'DELETE' }),
    (current, invitation) => ({
      ...current,
      invitations: current.invitations.filter((i) => i.id !== invitation.id),
    }),
  )
  const resend = useMembersChange(
    (invitation: PendingInvitation) =>
      api('/members/invitations', {
        method: 'POST',
        body: { invitations: [{ email: invitation.email, role: invitation.role }] },
      }),
    (current, invitation) => {
      const now = new Date()
      return {
        ...current,
        invitations: current.invitations.map((i) =>
          i.id === invitation.id
            ? {
                ...i,
                createdAt: now.toISOString(),
                expiresAt: new Date(now.getTime() + 7 * 86_400_000).toISOString(),
              }
            : i,
        ),
      }
    },
  )

  if (!data) return null
  const organization = me.organization?.name ?? 'l’organisation'
  const admins = data.members.filter((m) => m.role === 'admin').length

  return (
    <SettingsLayout me={me}>
      <SettingsHeader
        title="Membres"
        description={`Les personnes ${ofName(organization)} et leur rôle. Les droits sur chaque projet se donnent dans son équipe.`}
      />

      <SettingsSection title="Inviter">
        <SettingsBlock>
          <p className="text-[13px] leading-normal text-muted-foreground">
            Chaque personne reçoit un lien par e-mail, valable 7 jours, pour créer son compte. Vous
            pouvez coller plusieurs adresses d’un coup.
          </p>
          <InviteMembers ref={invite} />
        </SettingsBlock>
      </SettingsSection>

      {data.invitations.length > 0 ? (
        <SettingsSection title={`Invitations en attente (${data.invitations.length})`}>
          {data.invitations.map((invitation) => {
            const expired = new Date(invitation.expiresAt) < new Date()
            const pending = invitation.id.startsWith('pending-')
            return (
              <SettingsRow
                key={invitation.id}
                icon={<Mail />}
                title={invitation.email}
                description={
                  <>
                    {ROLE_LABELS[invitation.role]}
                    {' · '}
                    {pending
                      ? 'envoi…'
                      : expired
                        ? 'lien expiré'
                        : `${invitation.inviterName ? `invité par ${invitation.inviterName}, ` : ''}lien valable jusqu’au ${shortDate.format(new Date(invitation.expiresAt))}`}
                  </>
                }
                control={
                  pending ? null : (
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`Renvoyer l’invitation à ${invitation.email}`}
                        onClick={() => resend.mutate(invitation)}
                      >
                        Renvoyer
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`Annuler l’invitation de ${invitation.email}`}
                        onClick={() => cancel.mutate(invitation)}
                      >
                        Annuler
                      </Button>
                    </div>
                  )
                }
              />
            )
          })}
        </SettingsSection>
      ) : null}

      <SettingsSection title={`Membres (${data.members.length})`}>
        {data.members.map((member) => {
          const self = member.userId === me.user.id
          const lastAdmin = member.role === 'admin' && admins <= 1
          return (
            <SettingsRow
              key={member.userId}
              icon={<UserAvatar name={member.name} image={member.image} />}
              title={
                <>
                  {member.name}
                  {self ? <span className="font-normal text-muted-foreground"> · vous</span> : null}
                </>
              }
              description={
                <>
                  {member.email}
                  {' · '}
                  {member.projects === 0
                    ? 'aucun projet'
                    : member.projects === 1
                      ? '1 projet'
                      : `${member.projects} projets`}
                  {' · '}
                  <span title={`Depuis le ${dateFormat.format(new Date(member.joinedAt))}`}>
                    depuis le {shortDate.format(new Date(member.joinedAt))}
                  </span>
                </>
              }
              control={
                <div className="flex items-center gap-2">
                  <Select
                    items={ROLE_ITEMS}
                    value={member.role}
                    disabled={self}
                    onValueChange={(value) =>
                      value &&
                      value !== member.role &&
                      changeRole.mutate({ userId: member.userId, role: value })
                    }
                  >
                    <SelectTrigger
                      aria-label={`Rôle de ${member.name}`}
                      title={self ? 'Un autre administrateur peut changer votre rôle.' : undefined}
                      className="w-40"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent align="end" alignItemWithTrigger={false} className="w-80">
                      {ROLE_ITEMS.map((item) => (
                        <SelectItem
                          key={item.value}
                          value={item.value}
                          disabled={lastAdmin && item.value !== 'admin'}
                        >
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
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Plus d’actions pour ${member.name}`}
                          disabled={self}
                        />
                      }
                    >
                      <MoreHorizontal />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        variant="destructive"
                        disabled={lastAdmin}
                        onClick={() => setRemoving(member)}
                      >
                        Retirer de l’organisation…
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              }
            />
          )
        })}
      </SettingsSection>

      <RemoveMemberDialog
        member={removing}
        members={data.members}
        onClose={() => setRemoving(null)}
      />
    </SettingsLayout>
  )
}
