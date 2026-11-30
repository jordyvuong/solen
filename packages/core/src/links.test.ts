import { describe, expect, it } from 'vitest'
import { isBlockedHost, isPublicAddress, pageTitle } from './links'

describe('isPublicAddress', () => {
  it('lets public addresses through', () => {
    for (const ip of ['8.8.8.8', '93.184.216.34', '2606:4700:4700::1111', '172.32.0.1']) {
      expect(isPublicAddress(ip)).toBe(true)
    }
  })

  it('stops private networks, loopback, link-local and cloud metadata', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.10',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '255.255.255.255',
      '::1',
      '::',
      'fd00::1',
      'fe80::1',
      '::ffff:10.0.0.1',
      '::ffff:127.0.0.1',
    ]) {
      expect(isPublicAddress(ip)).toBe(false)
    }
  })
})

describe('isBlockedHost', () => {
  it('blocks local names and private address literals', () => {
    for (const host of [
      'localhost',
      'app.localhost',
      'nas.local',
      '127.0.0.1',
      '[::1]',
      '10.0.0.8',
    ]) {
      expect(isBlockedHost(host)).toBe(true)
    }
    for (const host of ['www.figma.com', 'github.com', '8.8.8.8']) {
      expect(isBlockedHost(host)).toBe(false)
    }
  })
})

describe('pageTitle', () => {
  it('reads og:title first, then <title>, decoded and trimmed', () => {
    expect(
      pageTitle('<meta property="og:title" content="Accueil &mdash; v3"><title>X</title>'),
    ).toBe('Accueil &mdash; v3')
    expect(pageTitle('<title>\n  Pull #12 &amp; fix &#233;t&#xe9;\n</title>')).toBe(
      'Pull #12 & fix été',
    )
    expect(pageTitle('<p>no title</p>')).toBeNull()
  })
})
