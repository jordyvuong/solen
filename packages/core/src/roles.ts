/**
 * Roles granted per project (or per organization for admin and executive).
 * See "Utilisateurs et rôles" in docs/cahier-des-charges.md.
 */
export const ROLES = [
  'admin',
  'executive',
  'project_manager',
  'approver',
  'contributor',
  'guest',
] as const

export type Role = (typeof ROLES)[number]

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value)
}
