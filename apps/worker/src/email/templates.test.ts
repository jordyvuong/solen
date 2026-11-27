import { describe, expect, it } from 'vitest'
import { renderEmail } from './templates'

describe('renderEmail', () => {
  it('renders an invitation with the organization and the link', () => {
    const email = renderEmail({
      template: 'invitation',
      to: 'marie@example.com',
      data: {
        organizationName: 'Studio Ariane',
        inviterName: 'Jordy',
        url: 'https://projets.example.com/invitation/abc',
      },
    })
    expect(email.subject).toBe('Jordy vous invite à rejoindre Studio Ariane sur Ariane')
    expect(email.text).toContain('https://projets.example.com/invitation/abc')
    expect(email.html).toContain('href="https://projets.example.com/invitation/abc"')
  })

  it('renders a sign-in link valid 15 minutes', () => {
    const email = renderEmail({
      template: 'magic-link',
      to: 'marie@example.com',
      data: {
        name: 'Marie',
        url: 'https://projets.example.com/api/auth/magic-link/verify?token=t',
      },
    })
    expect(email.subject).toBe('Votre lien de connexion à Ariane')
    expect(email.text).toContain('15 minutes')
    expect(email.html).toContain(
      'href="https://projets.example.com/api/auth/magic-link/verify?token=t"',
    )
  })

  it('explains why no link is sent to an account with two-factor authentication', () => {
    const email = renderEmail({
      template: 'magic-link-unavailable',
      to: 'marie@example.com',
      data: { name: 'Marie', url: 'https://projets.example.com/connexion' },
    })
    expect(email.text).toContain('double authentification')
    expect(email.text).not.toContain('magic-link/verify')
  })

  it('escapes user-provided names in HTML', () => {
    const email = renderEmail({
      template: 'reset-password',
      to: 'x@example.com',
      data: { name: '<img src=x onerror=alert(1)>', url: 'https://example.com/r' },
    })
    expect(email.html).not.toContain('<img')
    expect(email.html).toContain('&lt;img src=x onerror=alert(1)&gt;')
  })
})
