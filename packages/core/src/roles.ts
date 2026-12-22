/**
 * Roles (see docs/adr/0001-organisations-et-comptes.md and 0003-projets-phases-et-equipes.md).
 *
 * Organization roles apply to the whole organization; project roles are granted
 * per project, so one person can manage a project and contribute to another.
 */

export const ORG_ROLES = ['admin', 'executive', 'member'] as const
export type OrgRole = (typeof ORG_ROLES)[number]

export const PROJECT_ROLES = ['project_manager', 'approver', 'contributor', 'guest'] as const
export type ProjectRole = (typeof PROJECT_ROLES)[number]

export function isOrgRole(value: unknown): value is OrgRole {
  return typeof value === 'string' && (ORG_ROLES as readonly string[]).includes(value)
}

export function isProjectRole(value: unknown): value is ProjectRole {
  return typeof value === 'string' && (PROJECT_ROLES as readonly string[]).includes(value)
}

/** Admins manage members, connectors, storage, thresholds and templates. */
export function canManageOrganization(role: OrgRole): boolean {
  return role === 'admin'
}

/** Admins and executives see every project of the organization. */
export function canSeeAllProjects(role: OrgRole): boolean {
  return role === 'admin' || role === 'executive'
}
