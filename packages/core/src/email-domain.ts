/**
 * Allowed email domains: an organization can let anyone whose address ends with
 * one of its domains (e.g. `atelier-nord.fr`) sign in with Google, Microsoft or
 * the company SSO without an invitation. They join as members.
 */

export const MAX_ALLOWED_DOMAINS = 20

/**
 * Public mailbox providers: allowing one would open the organization to anyone
 * holding an address there.
 */
const PUBLIC_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'outlook.fr',
  'hotmail.com',
  'hotmail.fr',
  'live.com',
  'live.fr',
  'msn.com',
  'yahoo.com',
  'yahoo.fr',
  'icloud.com',
  'me.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'gmx.com',
  'gmx.fr',
  'orange.fr',
  'wanadoo.fr',
  'free.fr',
  'sfr.fr',
  'laposte.net',
  'bbox.fr',
])

const DOMAIN_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

export type DomainError = 'invalid' | 'public'

/** Normalizes user input (`@Atelier-Nord.fr ` → `atelier-nord.fr`) or explains why it is refused. */
export function normalizeDomain(input: string): { domain: string } | { error: DomainError } {
  const domain = input.trim().toLowerCase().replace(/^@/, '').replace(/\.$/, '')
  if (!DOMAIN_PATTERN.test(domain)) return { error: 'invalid' }
  if (PUBLIC_EMAIL_DOMAINS.has(domain)) return { error: 'public' }
  return { domain }
}

/** The domain of an address, lowercased (`Marie@Atelier-Nord.fr` → `atelier-nord.fr`). */
export function emailDomain(email: string): string {
  return email
    .slice(email.lastIndexOf('@') + 1)
    .trim()
    .toLowerCase()
}

/** Exact match only: allowing `atelier-nord.fr` does not allow `mail.atelier-nord.fr`. */
export function isEmailDomainAllowed(email: string, allowedDomains: readonly string[]): boolean {
  if (!email.includes('@')) return false
  return allowedDomains.includes(emailDomain(email))
}
