import { createAccessControl } from 'better-auth/plugins/access'
import { defaultStatements } from 'better-auth/plugins/organization/access'
import type { OrgRole } from '@repo/core'

/**
 * Organization-level permissions enforced by the Better Auth organization plugin.
 * Project roles (project manager, approver…) live with the projects, not here.
 */
export const ac = createAccessControl(defaultStatements)

const nothing = { organization: [], member: [], invitation: [], team: [], ac: ['read'] } as const

export const orgRoles: Record<OrgRole, ReturnType<typeof ac.newRole>> = {
  admin: ac.newRole({
    organization: ['update', 'delete'],
    member: ['create', 'update', 'delete'],
    invitation: ['create', 'cancel'],
    team: ['create', 'update', 'delete'],
    ac: ['create', 'read', 'update', 'delete'],
  }),
  executive: ac.newRole(nothing),
  member: ac.newRole(nothing),
}
