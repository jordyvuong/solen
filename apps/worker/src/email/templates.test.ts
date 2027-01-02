import { describe, expect, it } from 'vitest'
import { renderEmail } from './templates'

describe('renderEmail', () => {
  it('renders an invitation with the organization and the link', () => {
    const email = renderEmail({
      template: 'invitation',
      to: 'marie@example.com',
      data: {
        organizationName: 'Studio Solen',
        inviterName: 'Jordy',
        url: 'https://projets.example.com/invitation/abc',
      },
    })
    expect(email.subject).toBe('Jordy vous invite à rejoindre Studio Solen sur Solen')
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
    expect(email.subject).toBe('Votre lien de connexion à Solen')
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

  it('sends the minutes of a meeting: decisions first, the recipient’s own actions apart', () => {
    const data = {
      name: 'Thomas',
      senderName: 'Léa',
      projectName: 'Refonte du site web',
      meetingTitle: 'Point <hebdo>',
      startsAt: '2026-12-03T13:00:00.000Z',
      endsAt: '2026-12-03T14:30:00.000Z',
      timeZone: 'Europe/Paris',
      decisions: ['On garde la maquette B'],
      actions: [
        { body: 'Livrer la page', assigneeName: 'Thomas', dueDate: '2026-12-10', mine: true },
        { body: 'Relire le texte', assigneeName: 'Ève', dueDate: null, mine: false },
      ],
      url: 'https://projets.example.com/projets/1/comptes-rendus?reunion=2',
    }
    const email = renderEmail({ template: 'meeting-minutes', to: 'tom@example.com', data })
    expect(email.subject).toBe('Compte rendu : Point <hebdo>')
    expect(email.text).toContain('jeudi 3 décembre 2026, 14 h – 15 h 30')
    expect(email.text).toMatch(/Décisions\n- On garde la maquette B/)
    expect(email.text).toMatch(/À faire de votre côté\n- Livrer la page \(pour le 10 déc\.\)/)
    expect(email.text).toMatch(/Autres actions\n- Relire le texte — Ève/)
    expect(email.text).toContain('Ouvrir la réunion : https://')
    expect(email.html).toContain('Point &lt;hebdo&gt;')

    // A guest does not see the meeting page: no link.
    const guest = renderEmail({
      template: 'meeting-minutes',
      to: 'gil@client.example',
      data: { ...data, url: null, decisions: [], actions: [] },
    })
    expect(guest.text).not.toContain('Ouvrir la réunion')
    expect(guest.text).toContain('Aucune décision ni action')
  })
})

describe('the backup alert', () => {
  const alert = (data: {
    problem: 'failed' | 'silent'
    lastSuccessAt: string | null
    error: string | null
  }) =>
    renderEmail({
      template: 'backup-alert',
      to: 'marie@example.com',
      data: { name: 'Marie', url: 'https://projets.example.com/parametres', ...data },
    })

  it('says what failed and since when nothing has been saved', () => {
    const email = alert({
      problem: 'failed',
      lastSuccessAt: '2027-01-02T02:04:00Z',
      error: 'Fatal: unable to <connect>',
    })
    expect(email.subject).toBe('La sauvegarde a échoué')
    expect(email.text).toContain('2 janvier 2027')
    expect(email.html).toContain('unable to &lt;connect&gt;')
  })

  it('says that the backup no longer runs, and that none ever succeeded', () => {
    const email = alert({ problem: 'silent', lastSuccessAt: null, error: null })
    expect(email.subject).toBe('La sauvegarde ne tourne plus')
    expect(email.text).toContain('Aucune sauvegarde n’a encore réussi.')
  })
})
