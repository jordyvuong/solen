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

  it('asks an approver for a decision, quoting the request', () => {
    const email = renderEmail({
      template: 'gate-requested',
      to: 'sophie@example.com',
      data: {
        name: 'Sophie',
        requesterName: 'Léa <Martin>',
        projectName: 'Refonte du site web',
        subject: 'la phase Production',
        message: 'Tout est prêt.',
        url: 'https://projets.example.com/projets/1',
      },
    })
    expect(email.subject).toBe('Validation demandée : Refonte du site web')
    expect(email.text).toContain('Léa <Martin> demande la validation de la phase Production')
    expect(email.html).toContain('Léa &lt;Martin&gt;')
    expect(email.html).toContain('« Tout est prêt. »')
  })

  it('tells the requester a refusal, with its reason', () => {
    const email = renderEmail({
      template: 'gate-decided',
      to: 'lea@example.com',
      data: {
        name: 'Léa',
        projectName: 'Refonte du site web',
        subject: 'la phase Production',
        outcome: 'rejected',
        deciderName: 'Sophie',
        comment: 'Il manque le rendu de la chapelle.',
        url: 'https://projets.example.com/projets/1',
      },
    })
    expect(email.subject).toBe('Validation refusée : Refonte du site web')
    expect(email.text).toContain('est refusée, par Sophie')
    expect(email.text).toContain('Il manque le rendu de la chapelle.')
  })

  it('tells someone they are named in a comment, escaping what it says', () => {
    const email = renderEmail({
      template: 'document-mention',
      to: 'tom@example.com',
      data: {
        name: 'Thomas',
        authorName: 'Léa <Martin>',
        projectName: 'Refonte du site web',
        comment: 'Voir avec @Thomas : <b>2 s</b> ?',
        url: 'https://projets.example.com/projets/1/cahier-des-charges',
      },
    })
    expect(email.subject).toBe('Léa <Martin> vous a mentionné : Refonte du site web')
    expect(email.text).toContain('« Voir avec @Thomas : <b>2 s</b> ? »')
    expect(email.html).toContain('Voir avec @Thomas : &lt;b&gt;2 s&lt;/b&gt; ?')
    expect(email.html).toContain('Léa &lt;Martin&gt;')
  })

  it('tells someone they are named in a comment on a task', () => {
    const email = renderEmail({
      template: 'task-mention',
      to: 'tom@example.com',
      data: {
        name: 'Thomas',
        authorName: 'Léa',
        projectName: 'Refonte du site web',
        taskKey: 'RSW-12',
        taskTitle: 'Valider <la> maquette',
        comment: 'Peux-tu regarder, @Thomas ?',
        url: 'https://projets.example.com/projets/1/taches?tache=RSW-12',
      },
    })
    expect(email.subject).toBe('Léa vous a mentionné : RSW-12')
    expect(email.text).toContain('tâche RSW-12 « Valider <la> maquette »')
    expect(email.html).toContain('Valider &lt;la&gt; maquette')
  })
})
