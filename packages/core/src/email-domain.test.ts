import { describe, expect, it } from 'vitest'
import { emailDomain, isEmailDomainAllowed, normalizeDomain } from './email-domain'

describe('normalizeDomain', () => {
  it('lowercases and strips a leading @, spaces and a trailing dot', () => {
    expect(normalizeDomain('  @Atelier-Nord.FR. ')).toEqual({ domain: 'atelier-nord.fr' })
  })

  it('accepts subdomains', () => {
    expect(normalizeDomain('paris.atelier-nord.fr')).toEqual({ domain: 'paris.atelier-nord.fr' })
  })

  it('refuses malformed domains', () => {
    for (const input of ['', 'atelier', 'atelier nord.fr', '-atelier.fr', 'marie@atelier.fr']) {
      expect(normalizeDomain(input)).toEqual({ error: 'invalid' })
    }
  })

  it('refuses public mailbox providers', () => {
    expect(normalizeDomain('gmail.com')).toEqual({ error: 'public' })
    expect(normalizeDomain('Orange.fr')).toEqual({ error: 'public' })
  })
})

describe('isEmailDomainAllowed', () => {
  const allowed = ['atelier-nord.fr']

  it('matches the domain of the address, ignoring case', () => {
    expect(isEmailDomainAllowed('Marie@Atelier-Nord.fr', allowed)).toBe(true)
    expect(emailDomain('Marie@Atelier-Nord.fr')).toBe('atelier-nord.fr')
  })

  it('does not match subdomains or look-alikes', () => {
    expect(isEmailDomainAllowed('marie@mail.atelier-nord.fr', allowed)).toBe(false)
    expect(isEmailDomainAllowed('marie@atelier-nord.fr.evil.com', allowed)).toBe(false)
    expect(isEmailDomainAllowed('atelier-nord.fr', allowed)).toBe(false)
  })

  it('matches nothing when no domain is allowed', () => {
    expect(isEmailDomainAllowed('marie@atelier-nord.fr', [])).toBe(false)
  })
})
