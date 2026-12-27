import { describe, expect, it } from 'vitest'
import { firstLine, slackManifest, slackMentions, slackPermalink, slackText } from './slack'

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
