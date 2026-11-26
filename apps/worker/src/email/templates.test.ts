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
