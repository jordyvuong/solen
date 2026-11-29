import { PROJECT_ROLES, type ProjectRole } from '@repo/core'
import { Avatar, AvatarFallback } from '@repo/ui/components/avatar'
import { Button } from '@repo/ui/components/button'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@repo/ui/components/combobox'
import { Input } from '@repo/ui/components/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@repo/ui/components/select'
import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { SoonTag } from '#components/app-shell/soon'
import { FormMessage } from '#components/auth-shell'
import { errorMessage } from '#lib/messages'
import {
  initials,
  organizationMembersQuery,
  phaseColor,
  PROJECT_ROLE_LABELS,
  type OrganizationMember,
} from '#lib/projects'

const ROLE_ITEMS = PROJECT_ROLES.map((role) => ({ value: role, label: PROJECT_ROLE_LABELS[role] }))

const matches = (member: OrganizationMember, query: string) => {
  const q = query.trim().toLocaleLowerCase('fr')
  return (
    !q ||
    member.name.toLocaleLowerCase('fr').includes(q) ||
    member.email.toLocaleLowerCase('fr').includes(q)
  )
}

/**
 * "3. Les personnes" (Création mockup): the team and its roles. Phase approvers
 * and external guests come with phase gates; they are shown, marked "Bientôt".
 */
export function ProjectPeople({
  organizationId,
  meId,
  roles,
  onChange,
  phases,
}: {
  organizationId: string
  meId: string
  roles: Record<string, ProjectRole>
  onChange: (roles: Record<string, ProjectRole>) => void
  phases: string[]
}) {
  const { data: members, error } = useQuery(organizationMembersQuery(organizationId))
  if (error) return <FormMessage>{errorMessage(error)}</FormMessage>
  if (!members) return null

  const team = members.filter((member) => roles[member.userId])
  // You first, then in the organization's order.
  team.sort((a, b) => Number(b.userId === meId) - Number(a.userId === meId))
  const candidates = members.filter((member) => !roles[member.userId])

  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <div className="flex flex-col gap-6">
        <section aria-labelledby="team" className="overflow-hidden rounded-[14px] border bg-card">
          <div className="flex flex-col gap-3 px-3.5 pt-4 pb-3">
            <h2 id="team" className="text-[15px] font-semibold">
              Équipe
            </h2>
            <Combobox
              items={candidates}
              value={null}
              itemToStringLabel={(member: OrganizationMember) => member.name}
              filter={matches}
              onValueChange={(member: OrganizationMember | null) => {
                if (member) onChange({ ...roles, [member.userId]: 'contributor' })
              }}
            >
              <ComboboxInput
                aria-label="Ajouter un membre par nom ou e-mail"
                placeholder="Ajouter un membre par nom ou e-mail"
                showTrigger={false}
                className="w-full"
              />
              <ComboboxContent>
                <ComboboxEmpty>
                  {candidates.length === 0
                    ? 'Toute l’organisation est déjà dans l’équipe.'
                    : 'Personne de ce nom dans l’organisation.'}
                </ComboboxEmpty>
                <ComboboxList>
                  {(member: OrganizationMember) => (
                    <ComboboxItem key={member.userId} value={member}>
                      {member.name}
                      <span className="truncate text-muted-foreground">{member.email}</span>
                    </ComboboxItem>
                  )}
                </ComboboxList>
              </ComboboxContent>
            </Combobox>
          </div>
          <ul aria-label="Membres de l’équipe">
            {team.map((member) => {
              const role = roles[member.userId] as ProjectRole
              const isMe = member.userId === meId
              return (
                <li
                  key={member.userId}
                  className="flex flex-wrap items-center gap-3 border-t px-3.5 py-2.5"
                >
                  <Avatar>
                    <AvatarFallback>{initials(member.name)}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">
                      {member.name}
                      {isMe ? (
                        <span className="font-normal text-muted-foreground"> (vous)</span>
                      ) : null}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">{member.email}</div>
                  </div>
                  <Select
                    items={ROLE_ITEMS}
                    value={role}
                    onValueChange={(value) =>
                      value && onChange({ ...roles, [member.userId]: value })
                    }
                  >
                    <SelectTrigger aria-label={`Rôle de ${member.name}`} className="w-[150px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ROLE_ITEMS.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {/* The creator stays on the project they create (the API adds them anyway). */}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Retirer ${member.name}`}
                    className={isMe ? 'invisible' : 'text-subtle hover:text-foreground'}
                    disabled={isMe}
                    onClick={() => {
                      const { [member.userId]: _, ...rest } = roles
                      onChange(rest)
                    }}
                  >
                    <X aria-hidden />
                  </Button>
                </li>
              )
            })}
          </ul>
        </section>

        <section
          aria-labelledby="guests"
          className="flex flex-col gap-3 rounded-[14px] border bg-card px-3.5 py-4"
        >
          <div>
            <h2 id="guests" className="flex items-center gap-2 text-[15px] font-semibold">
              Invités externes
              <SoonTag className="ml-0" />
            </h2>
            <p className="mt-1 text-[13px] text-muted-foreground">
              Ils voient ce que vous partagez et peuvent valider une étape, sans créer de compte.
            </p>
          </div>
          <Input
            disabled
            aria-label="E-mail d’un invité externe (bientôt)"
            placeholder="E-mail d’un client ou d’un prestataire"
          />
        </section>
      </div>

      <section
        aria-labelledby="approvers"
        className="overflow-hidden rounded-[14px] border bg-card"
      >
        <div className="px-3.5 pt-4 pb-3">
          <h2 id="approvers" className="flex items-center gap-2 text-[15px] font-semibold">
            Qui valide chaque phase
            <SoonTag className="ml-0" />
          </h2>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Arrive avec la validation d’étape. D’ici là, le chef de projet clôt chaque phase.
          </p>
        </div>
        {phases.length === 0 ? (
          <p className="border-t px-3.5 py-3 text-[13px] text-muted-foreground">
            Aucune phase pour l’instant.
          </p>
        ) : (
          <ul>
            {phases.map((name, index) => (
              <li
                key={`${name}-${index}`}
                className="flex h-11 items-center gap-3 border-t px-3.5 text-sm text-muted-foreground"
              >
                <span
                  aria-hidden
                  className="size-2.5 flex-none rounded-[3px]"
                  style={{ background: phaseColor(index) }}
                />
                {name}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
