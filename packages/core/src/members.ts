/**
 * Members of an organization: invitations, role changes and removal (see
 * "Utilisateurs et rôles" in docs/cahier-des-charges.md and ADR 0001). Pure functions.
 */
import type { OrgRole } from './roles'

/** Invitations sent in one go from the Membres page. */
export const MAX_INVITATIONS_PER_REQUEST = 50

const EMAIL = /^[^\s@<>(),;"]+@[^\s@<>(),;"]+\.[^\s@<>(),;"]+$/

/**
 * The addresses in pasted text, in order and without duplicates: separated by
 * commas, semicolons, spaces or new lines, and "Name <address>" as an address book
 * copies them. Anything else is returned apart, so the person can fix it.
 */
export function splitEmails(text: string): { emails: string[]; invalid: string[] } {
  const emails: string[] = []
  const invalid: string[] = []
  const seen = new Set<string>()
  // Keep only what is inside <…> when present: "Marie Durand <marie@x.fr>".
  const bracketed = text.replace(/[^<>,;\n]*<([^<>]*)>/g, ' $1 ')
  for (const token of bracketed.split(/[\s,;]+/)) {
    const value = token.trim().replace(/^mailto:/i, '')
    if (!value) continue
    if (!EMAIL.test(value)) {
      invalid.push(value)
      continue
    }
    const key = value.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    emails.push(key)
  }
  return { emails, invalid }
}

/** Why a role change is refused, or null when it may go through. */
export function roleChangeError(change: {
  isSelf: boolean
  currentRole: OrgRole
  nextRole: OrgRole
  adminCount: number
}): 'cannot_change_own_role' | 'last_admin' | null {
  // Another admin decides: no one locks themselves out of the settings by mistake.
  if (change.isSelf) return 'cannot_change_own_role'
  if (change.currentRole === 'admin' && change.nextRole !== 'admin' && change.adminCount <= 1) {
    return 'last_admin'
  }
  return null
}

/** Why removing someone from the organization is refused, or null. */
export function removalError(removal: {
  isSelf: boolean
  role: OrgRole
  adminCount: number
}): 'cannot_remove_self' | 'last_admin' | null {
  if (removal.isSelf) return 'cannot_remove_self'
  if (removal.role === 'admin' && removal.adminCount <= 1) return 'last_admin'
  return null
}

/**
 * Projects someone leaving would leave without a project manager: they are its only
 * one. Each needs a successor before the removal (a project always has a manager).
 */
export function projectsToHandOver(
  userId: string,
  managers: readonly { projectId: string; userId: string }[],
): string[] {
  const byProject = new Map<string, string[]>()
  for (const { projectId, userId: manager } of managers) {
    byProject.set(projectId, [...(byProject.get(projectId) ?? []), manager])
  }
  return [...byProject]
    .filter(([, list]) => list.length === 1 && list[0] === userId)
    .map(([projectId]) => projectId)
}

/**
 * The successors chosen for those projects, or what is wrong: a project left
 * without one, or a successor who is the person leaving or not in the organization.
 */
export function handOverError(
  leaving: string,
  required: readonly string[],
  successors: Readonly<Record<string, string>>,
  organizationMembers: ReadonlySet<string>,
): 'successor_required' | 'invalid_successor' | null {
  for (const projectId of required) {
    const successor = successors[projectId]
    if (!successor) return 'successor_required'
    if (successor === leaving || !organizationMembers.has(successor)) return 'invalid_successor'
  }
  return null
}
