import type { OrgRole, ProjectIcon, ProjectStatus } from '@repo/core'
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from './api'
import { errorMessage } from './messages'
import { PROJECTS_KEY } from './projects'

export interface OrgMember {
  userId: string
  name: string
  email: string
  image: string | null
  role: OrgRole
  joinedAt: string
  /** Projects they are on (trash excluded). */
  projects: number
}

export interface PendingInvitation {
  id: string
  email: string
  role: OrgRole
  createdAt: string
  expiresAt: string
  inviterName: string | null
}

export interface Members {
  members: OrgMember[]
  invitations: PendingInvitation[]
}

export interface Removal {
  refusal: 'cannot_remove_self' | 'last_admin' | null
  /** Projects they are the only manager of: each needs a successor. */
  handOvers: {
    id: string
    name: string
    code: string
    icon: ProjectIcon
    status: ProjectStatus
    inTrash: boolean
  }[]
  openTasks: number
}

/** Under ['organization']: a `members.changed` message refreshes it (lib/realtime.ts). */
export const membersQuery = queryOptions({
  queryKey: ['organization', 'members-page'],
  queryFn: () => api<Members>('/members'),
})

export const removalQuery = (userId: string) =>
  queryOptions({
    queryKey: ['organization', 'members-page', userId, 'removal'],
    queryFn: () => api<Removal>(`/members/${userId}/removal`),
    staleTime: 0,
  })

export const ORG_ROLE_HINTS: Record<OrgRole, string> = {
  admin: 'Gère les membres, la sécurité et les réglages de l’organisation',
  executive: 'Voit tous les projets et approuve les lancements',
  member: 'Voit les projets dont il fait partie',
}

/** Invitation results the server gives per address. */
const INVITATION_ERRORS: Record<string, string> = {
  already_member: 'Fait déjà partie de l’organisation.',
  INVITATION_LIMIT_REACHED: 'Trop d’invitations en attente : annulez-en avant d’en envoyer.',
  YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE: 'Vous ne pouvez pas donner ce rôle.',
}

export function invitationError(code: string) {
  return INVITATION_ERRORS[code] ?? 'L’invitation n’a pas pu partir. Réessayez.'
}

/**
 * A change to the members list, shown at once (optimistic) and rolled back with
 * the API's reason if it refuses. Teams and projects follow (a removal changes them).
 */
export function useMembersChange<V>(
  mutationFn: (variables: V) => Promise<unknown>,
  apply: (members: Members, variables: V) => Members,
) {
  const queryClient = useQueryClient()
  const key = membersQuery.queryKey
  return useMutation({
    mutationFn,
    onMutate: async (variables) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData(key)
      if (previous) queryClient.setQueryData(key, apply(previous, variables))
      return { previous }
    },
    onError: (error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous)
      toast.error(errorMessage(error))
    },
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['organization'] }),
        queryClient.invalidateQueries({ queryKey: PROJECTS_KEY }),
        queryClient.invalidateQueries({ queryKey: ['me'] }),
      ])
    },
  })
}
