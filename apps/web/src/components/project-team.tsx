import { PROJECT_ROLES, type ProjectRole } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import { Label } from '@repo/ui/components/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@repo/ui/components/select'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MoreHorizontal } from 'lucide-react'
import { useId, useState } from 'react'
import { FormMessage } from '#components/auth-shell'
import { UserAvatar } from '#components/user-avatar'
import { api } from '#lib/api'
import { errorMessage } from '#lib/messages'
import {
  organizationMembersQuery,
  PROJECT_ROLE_HINTS,
  PROJECT_ROLE_LABELS,
  projectQuery,
  type Project,
  type ProjectMember,
} from '#lib/projects'

const ROLE_ITEMS = PROJECT_ROLES.map((role) => ({ value: role, label: PROJECT_ROLE_LABELS[role] }))

type TeamChange =
  | { kind: 'add'; member: ProjectMember }
  | { kind: 'role'; userId: string; role: ProjectRole }
  | { kind: 'remove'; userId: string }

/**
 * Team changes, applied on screen at once (optimistic) and rolled back if the
 * API refuses, with its reason.
 */
function useTeamChange(project: Project) {
  const queryClient = useQueryClient()
  const key = projectQuery(project.id).queryKey

  return useMutation({
    mutationFn: async (change: TeamChange) => {
      const base = `/projects/${project.id}/members`
      if (change.kind === 'add') {
        await api(base, {
          method: 'POST',
          body: { userId: change.member.userId, role: change.member.role },
        })
      } else if (change.kind === 'role') {
        await api(`${base}/${change.userId}`, { method: 'PATCH', body: { role: change.role } })
      } else {
        await api(`${base}/${change.userId}`, { method: 'DELETE' })
      }
    },
    onMutate: async (change) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData(key)
      queryClient.setQueryData(key, (current) => {
        if (!current) return current
        const members =
          change.kind === 'add'
            ? [...current.members, change.member]
            : change.kind === 'role'
              ? current.members.map((m) =>
                  m.userId === change.userId ? { ...m, role: change.role } : m,
                )
              : current.members.filter((m) => m.userId !== change.userId)
        return { ...current, members }
      })
      return { previous }
    },
    onError: (_error, _change, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous)
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  })
}

/** "Équipe" card of the project page: who is on it and in which role. */
export function ProjectTeam({
  project,
  meId,
  organizationId,
  canEdit,
}: {
  project: Project
  meId: string
  organizationId: string
  canEdit: boolean
}) {
  const change = useTeamChange(project)
  const [adding, setAdding] = useState(false)

  return (
    <section
      aria-labelledby="project-team"
      className="flex flex-col gap-3.5 rounded-xl border bg-card px-5 py-[18px]"
    >
      <div className="flex items-center justify-between">
        <h2 id="project-team" className="text-base font-semibold">
          Équipe
        </h2>
        {canEdit ? (
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            Ajouter
          </Button>
        ) : null}
      </div>
      <FormMessage>{change.error ? errorMessage(change.error) : null}</FormMessage>
      <ul className="flex flex-col gap-3">
        {project.members.map((member) => (
          <li key={member.userId} className="flex items-center gap-3">
            <UserAvatar name={member.name} image={member.image} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">
                {member.name}
                {member.userId === meId ? (
                  <span className="text-muted-foreground"> (vous)</span>
                ) : null}
              </div>
              <div className="text-xs text-muted-foreground">
                {PROJECT_ROLE_LABELS[member.role]}
              </div>
            </div>
            {canEdit ? (
              <MemberMenu
                member={member}
                onRole={(role) => change.mutate({ kind: 'role', userId: member.userId, role })}
                onRemove={() => change.mutate({ kind: 'remove', userId: member.userId })}
              />
            ) : null}
          </li>
        ))}
      </ul>
      {canEdit ? (
        <AddMemberDialog
          open={adding}
          onOpenChange={setAdding}
          project={project}
          organizationId={organizationId}
          onAdd={(member) => {
            change.mutate({ kind: 'add', member })
            setAdding(false)
          }}
        />
      ) : null}
    </section>
  )
}

function MemberMenu({
  member,
  onRole,
  onRemove,
}: {
  member: ProjectMember
  onRole: (role: ProjectRole) => void
  onRemove: () => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Modifier le rôle de ${member.name}`}
            className="text-muted-foreground"
          />
        }
      >
        <MoreHorizontal aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Rôle sur le projet</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={member.role}
            onValueChange={(value) => onRole(value as ProjectRole)}
          >
            {PROJECT_ROLES.map((role) => (
              // One choice: the menu closes on it (Base UI keeps radio menus open by default).
              <DropdownMenuRadioItem key={role} value={role} closeOnClick>
                {PROJECT_ROLE_LABELS[role]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={onRemove}>
          Retirer du projet
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function AddMemberDialog({
  open,
  onOpenChange,
  project,
  organizationId,
  onAdd,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  project: Project
  organizationId: string
  onAdd: (member: ProjectMember) => void
}) {
  const { data: everyone = [] } = useQuery({
    ...organizationMembersQuery(organizationId),
    enabled: open,
  })
  const candidates = everyone.filter(
    (person) => !project.members.some((member) => member.userId === person.userId),
  )
  const [userId, setUserId] = useState<string | null>(null)
  const [role, setRole] = useState<ProjectRole>('contributor')
  const personId = useId()
  const roleId = useId()
  const person = candidates.find((candidate) => candidate.userId === userId)

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (!next) setUserId(null)
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ajouter au projet</DialogTitle>
          <DialogDescription>
            Parmi les membres de l’organisation. Pour quelqu’un d’extérieur, invitez-le d’abord dans
            l’organisation.
          </DialogDescription>
        </DialogHeader>
        {candidates.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            Tous les membres de l’organisation sont déjà sur le projet.
          </p>
        ) : (
          <form
            id="add-member"
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              if (person) onAdd({ ...person, role })
            }}
          >
            <div className="grid gap-2">
              <Label id={personId}>Personne</Label>
              <Select
                items={candidates.map((c) => ({ value: c.userId, label: c.name }))}
                value={userId}
                onValueChange={setUserId}
              >
                <SelectTrigger aria-labelledby={personId} className="w-full">
                  <SelectValue placeholder="Choisir une personne" />
                </SelectTrigger>
                {/* Under the field, as wide as it: a photo, the name, the address beneath. */}
                <SelectContent align="start" alignItemWithTrigger={false}>
                  {candidates.map((candidate) => (
                    <SelectItem key={candidate.userId} value={candidate.userId}>
                      <div className="flex min-w-0 items-center gap-2.5 py-0.5">
                        <UserAvatar name={candidate.name} image={candidate.image} size="sm" />
                        <div className="min-w-0">
                          <div className="truncate">{candidate.name}</div>
                          <div className="truncate text-xs text-muted-foreground">
                            {candidate.email}
                          </div>
                        </div>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label id={roleId}>Rôle</Label>
              <Select
                items={ROLE_ITEMS}
                value={role}
                onValueChange={(value) => value && setRole(value)}
              >
                <SelectTrigger aria-labelledby={roleId} className="w-full">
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
              <p className="text-xs text-muted-foreground">{PROJECT_ROLE_HINTS[role]}</p>
            </div>
          </form>
        )}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Annuler</DialogClose>
          {candidates.length > 0 ? (
            <Button type="submit" form="add-member" disabled={!person}>
              Ajouter
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
