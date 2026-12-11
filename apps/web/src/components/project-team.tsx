import { PROJECT_ROLES, type ProjectRole } from '@repo/core'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@repo/ui/components/alert-dialog'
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
  const [removing, setRemoving] = useState<ProjectMember | null>(null)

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
                onRemove={() => setRemoving(member)}
              />
            ) : null}
          </li>
        ))}
      </ul>
      {canEdit ? (
        <RemoveMemberDialog
          project={project}
          member={removing}
          onClose={() => setRemoving(null)}
          onConfirm={(member) => change.mutate({ kind: 'remove', userId: member.userId })}
        />
      ) : null}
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

/**
 * Confirms a removal from the team, with what it changes on the project: the
 * phases they own lose their owner, those they approve lose an approver.
 */
function RemoveMemberDialog({
  project,
  member,
  onClose,
  onConfirm,
}: {
  project: Project
  member: ProjectMember | null
  onClose: () => void
  onConfirm: (member: ProjectMember) => void
}) {
  // Kept while the dialog closes, so its text does not vanish mid-animation.
  const [shown, setShown] = useState(member)
  if (member && member !== shown) setShown(member)
  const owned = shown ? project.phases.filter((phase) => phase.ownerId === shown.userId) : []
  const approved = shown
    ? project.phases.filter(
        (phase) => phase.status !== 'done' && phase.approverIds.includes(shown.userId),
      )
    : []
  // A project always keeps a manager (the API refuses): say so before, not after.
  const lastManager =
    shown?.role === 'project_manager' &&
    project.members.filter((m) => m.role === 'project_manager').length === 1
  const names = (phases: { name: string }[]) =>
    phases.map((phase) => `«\u00a0${phase.name}\u00a0»`).join(', ')

  return (
    <AlertDialog open={member !== null} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {lastManager
              ? `${shown?.name} ne peut pas quitter le projet`
              : `Retirer ${shown?.name} du projet ?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {lastManager
              ? `${shown?.name} est le seul chef de projet. Donnez ce rôle à une autre personne de l’équipe d’abord : un projet garde toujours un chef de projet.`
              : `${shown?.name} quitte l’équipe de «\u00a0${project.name}\u00a0». Vous pourrez l’ajouter de nouveau.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {!lastManager && (owned.length > 0 || approved.length > 0) ? (
          <ul className="flex list-disc flex-col gap-1 pl-5 text-[13px] text-muted-foreground">
            {owned.length > 0 ? (
              <li>
                {owned.length === 1 ? 'La phase ' : 'Les phases '}
                {names(owned)}
                {owned.length === 1
                  ? ' n’aura plus de responsable.'
                  : ' n’auront plus de responsable.'}
              </li>
            ) : null}
            {approved.length > 0 ? (
              <li>
                {approved.length === 1 ? 'La phase ' : 'Les phases '}
                {names(approved)}
                {approved.length === 1
                  ? ' perd un de ses valideurs.'
                  : ' perdent un de leurs valideurs.'}
              </li>
            ) : null}
          </ul>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel>{lastManager ? 'Compris' : 'Annuler'}</AlertDialogCancel>
          {lastManager ? null : (
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (member) onConfirm(member)
                onClose()
              }}
            >
              Retirer du projet
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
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
          Retirer du projet…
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
  const { data: everyone = [], isSuccess } = useQuery({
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

  // Everyone is already on the project: a notice with one way out, not a form.
  if (isSuccess && candidates.length === 0) {
    return (
      <AlertDialog open={open} onOpenChange={onOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Tout le monde est déjà sur le projet</AlertDialogTitle>
            <AlertDialogDescription>
              Tous les membres de l’organisation en font partie. Pour quelqu’un d’extérieur,
              invitez-le d’abord dans l’organisation.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="py-2.5">
            <AlertDialogCancel>Fermer</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    )
  }

  return (
    <Dialog
      open={open && isSuccess}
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
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Annuler</DialogClose>
          <Button type="submit" form="add-member" disabled={!person}>
            Ajouter
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
