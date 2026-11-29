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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@repo/ui/components/select'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { FormMessage } from '#components/auth-shell'
import { ProjectIcon } from '#components/project-icon'
import { UserAvatar } from '#components/user-avatar'
import { api } from '#lib/api'
import { removalQuery, useMembersChange, type OrgMember } from '#lib/members'
import { errorMessage } from '#lib/messages'

/**
 * Removing someone from the organization. The projects they are the only manager
 * of need a successor first, chosen here; then they leave every team, and their
 * phases and open tasks wait for someone else.
 */
export function RemoveMemberDialog({
  member,
  members,
  onClose,
}: {
  member: OrgMember | null
  members: OrgMember[]
  onClose: () => void
}) {
  return (
    <Dialog open={member !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        {member ? <Removal member={member} members={members} onDone={onClose} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function Removal({
  member,
  members,
  onDone,
}: {
  member: OrgMember
  members: OrgMember[]
  onDone: () => void
}) {
  const { data: removal, error } = useQuery(removalQuery(member.userId))
  const [successors, setSuccessors] = useState<Record<string, string>>({})
  const candidates = members.filter((m) => m.userId !== member.userId)
  const items = candidates.map((c) => ({ value: c.userId, label: c.name }))

  const remove = useMembersChange(
    (body: { successors: Record<string, string> }) =>
      api(`/members/${member.userId}`, { method: 'DELETE', body }),
    (current) => ({
      ...current,
      members: current.members.filter((m) => m.userId !== member.userId),
    }),
  )

  const handOvers = removal?.handOvers ?? []
  const ready = removal && !removal.refusal && handOvers.every((p) => successors[p.id])

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ready) return
        remove.mutate({ successors })
        onDone()
      }}
    >
      <DialogHeader>
        <DialogTitle>Retirer {member.name} de l’organisation ?</DialogTitle>
        <DialogDescription>
          {member.name} n’aura plus accès à Ariane. Son travail reste dans les projets et le journal
          d’audit ; vous pourrez l’inviter de nouveau.
        </DialogDescription>
      </DialogHeader>

      {error ? <FormMessage>{errorMessage(error)}</FormMessage> : null}
      {removal?.refusal ? (
        <FormMessage>{errorMessage({ status: 409, code: removal.refusal })}</FormMessage>
      ) : null}

      {removal && !removal.refusal ? (
        <div className="flex flex-col gap-4 text-sm">
          {handOvers.length > 0 ? (
            <section className="flex flex-col gap-2.5" aria-label="Projets à reprendre">
              <p className="text-foreground-2">
                {handOvers.length === 1
                  ? 'Personne d’autre ne dirige ce projet. Qui le reprend ?'
                  : 'Personne d’autre ne dirige ces projets. Qui reprend chacun d’eux ?'}
              </p>
              <ul className="flex flex-col divide-y rounded-lg border">
                {handOvers.map((project) => (
                  <li key={project.id} className="flex items-center gap-3 px-3 py-2.5">
                    <ProjectIcon
                      icon={project.icon}
                      className="size-4 shrink-0 text-muted-foreground"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium" id={`handover-${project.id}`}>
                        {project.name}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {project.code}
                        {project.inTrash ? ' · à la corbeille' : ''}
                      </div>
                    </div>
                    <Select
                      items={items}
                      value={successors[project.id] ?? null}
                      onValueChange={(value) =>
                        value && setSuccessors((current) => ({ ...current, [project.id]: value }))
                      }
                    >
                      <SelectTrigger
                        aria-label={`Nouveau chef de projet de ${project.name}`}
                        className="w-48"
                      >
                        <SelectValue placeholder="Choisir une personne" />
                      </SelectTrigger>
                      <SelectContent align="end" alignItemWithTrigger={false} className="min-w-64">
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
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <ul className="flex list-disc flex-col gap-1 pl-5 text-[13px] text-muted-foreground">
            <li>
              {member.projects === 0
                ? 'Ne fait partie d’aucune équipe de projet.'
                : member.projects === 1
                  ? 'Sort de l’équipe de son projet.'
                  : `Sort des équipes de ses ${member.projects} projets.`}
            </li>
            {removal.openTasks > 0 ? (
              <li>
                {removal.openTasks === 1
                  ? 'Sa tâche en cours n’aura plus de responsable.'
                  : `Ses ${removal.openTasks} tâches en cours n’auront plus de responsable.`}
              </li>
            ) : null}
            <li>Ses phases attendront un nouveau responsable.</li>
          </ul>
        </div>
      ) : null}

      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Annuler</DialogClose>
        <Button type="submit" variant="destructive" disabled={!ready}>
          Retirer de l’organisation
        </Button>
      </DialogFooter>
    </form>
  )
}
