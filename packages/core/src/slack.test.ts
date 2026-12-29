import { describe, expect, it } from 'vitest'
import {
  firstLine,
  slackManifest,
  slackMentions,
  slackPermalink,
  slackText,
  slackGateMessage,
  slackMinutesMessage,
} from './slack'

describe('slackText', () => {
  it('reads links, mentions, channels and entities as plain text', () => {
    const raw = 'Vu avec <@U1> : <https://exemple.fr|le devis> &amp; <#C1|general> &lt;ok&gt;'
    expect(slackText(raw, new Map([['U1', 'Léa']]))).toBe('Vu avec @Léa : le devis & #general <ok>')
  })

  it('keeps a bare address and names nobody it does not know', () => {
    expect(slackText('<https://exemple.fr> <@U9>')).toBe('https://exemple.fr @quelqu’un')
  })

  it('lists the people named once each', () => {
    expect(slackMentions('<@U1> <@U2|bob> <@U1>')).toEqual(['U1', 'U2'])
  })
})

describe('slackPermalink', () => {
  const base = { domain: 'atelier', channelId: 'C1', ts: '1700000000.000100' }

  it('points to the message, and to its thread when it is a reply', () => {
    expect(slackPermalink(base)).toBe('https://atelier.slack.com/archives/C1/p1700000000000100')
    expect(slackPermalink({ ...base, threadTs: '1699999999.000001' })).toContain(
      '?thread_ts=1699999999.000001&cid=C1',
    )
  })
})

it('proposes the first line as a title', () => {
  expect(firstLine('Un titre\nLa suite', 50)).toBe('Un titre')
  expect(firstLine('abcdefgh', 5)).toBe('abcd…')
})

it('asks for Socket Mode and the message shortcut', () => {
  const manifest = JSON.parse(slackManifest())
  expect(manifest.settings.socket_mode_enabled).toBe(true)
  expect(manifest.features.shortcuts[0].type).toBe('message')
})

describe('slackGateMessage', () => {
  const notice = {
    status: 'pending' as const,
    subject: 'la phase Production',
    projectName: 'Visite <Vincennes>',
    requesterName: 'Léa',
    approvers: [
      { name: 'Tom', answered: true },
      { name: 'Claire', answered: false },
    ],
    fallback: 'le chef de projet',
    deciderNames: [],
    criteria: { total: 5, checked: 4, waived: 1 },
    url: 'https://solen.example/projets/1',
  }

  it('says who is awaited and where the criteria stand, and opens in Solen', () => {
    const { blocks } = slackGateMessage(notice)
    const sent = JSON.stringify(blocks)
    expect(sent).toContain('Tom (a répondu), Claire')
    expect(sent).toContain('4 sur 5 cochés, 1 levé')
    expect(sent).toContain('Visite &lt;Vincennes&gt;')
    expect(sent).toContain(notice.url)
  })

  it('says who decided once decided, and nothing more once withdrawn', () => {
    const decided = slackGateMessage({ ...notice, status: 'approved', deciderNames: ['Claire'] })
    expect(JSON.stringify(decided.blocks)).toContain('Par Claire')
    const withdrawn = JSON.stringify(slackGateMessage({ ...notice, status: 'cancelled' }).blocks)
    expect(withdrawn).not.toContain('Critères')
    expect(withdrawn).not.toContain('Attendue')
  })
})

describe('slackMinutesMessage', () => {
  const minutes = {
    meetingTitle: 'Point <hebdo>',
    projectName: 'Visite Vincennes',
    startsAt: '2026-12-03T09:00:00.000Z',
    timeZone: 'Europe/Paris',
    decisions: ['Recette maintenue <!channel>'],
    actions: [
      { body: 'Prêter les casques', assigneeName: 'Léa', dueDate: '2026-12-05' },
      { body: 'Relancer le fournisseur', assigneeName: null, dueDate: null },
    ],
    url: 'https://solen.example/projets/p/comptes-rendus?reunion=m',
  }

  it('lists the decisions and the actions left, with who and when', () => {
    const sent = JSON.stringify(slackMinutesMessage(minutes).blocks)
    expect(sent).toContain('jeudi 3 décembre')
    expect(sent).toContain('Prêter les casques · Léa, 5 déc.')
    expect(sent).toContain('Relancer le fournisseur · sans responsable')
    expect(sent).toContain(minutes.url)
  })

  it('escapes what people wrote: no markup, no one is called', () => {
    const sent = JSON.stringify(slackMinutesMessage(minutes))
    expect(sent).toContain('&lt;!channel&gt;')
    expect(sent).not.toContain('<!channel>')
  })

  it('says how many lines are left out, and stays within a Slack section', () => {
    const many = Array.from({ length: 50 }, (_, i) => `Décision ${i} ${'&'.repeat(480)}`)
    const { blocks } = slackMinutesMessage({ ...minutes, decisions: many, actions: [] })
    const text = (blocks[1] as { text: { text: string } }).text.text
    expect(text.length).toBeLessThanOrEqual(3000)
    expect(text).toMatch(/et 4\d autres dans Solen/)
  })

  it('says so when there is nothing to report', () => {
    const { blocks } = slackMinutesMessage({ ...minutes, decisions: [], actions: [] })
    expect(JSON.stringify(blocks)).toContain('Aucune décision ni action')
  })
})
