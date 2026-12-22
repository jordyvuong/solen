/**
 * Links given as a proof (ADR 0006, decision 19): the server opens them to check
 * they answer and read their title, but never an address of a private network
 * (the client's own servers, the cloud's metadata service): pure checks here.
 */

/** IPv4 ranges a link may not reach: private, loopback, link-local, shared, reserved. */
const BLOCKED_V4: [number, number][] = [
  [0x00000000, 8], // 0.0.0.0/8 "this network"
  [0x0a000000, 8], // 10/8
  [0x64400000, 10], // 100.64/10 shared (carrier NAT)
  [0x7f000000, 8], // 127/8 loopback
  [0xa9fe0000, 16], // 169.254/16 link-local, cloud metadata
  [0xac100000, 12], // 172.16/12
  [0xc0000000, 24], // 192.0.0/24
  [0xc0000200, 24], // 192.0.2/24 documentation
  [0xc0a80000, 16], // 192.168/16
  [0xc6120000, 15], // 198.18/15 benchmarking
  [0xc6336400, 24], // 198.51.100/24 documentation
  [0xcb007100, 24], // 203.0.113/24 documentation
  [0xe0000000, 4], // 224/4 multicast
  [0xf0000000, 4], // 240/4 reserved, broadcast
]

function v4ToNumber(address: string): number | null {
  const parts = address.split('.')
  if (parts.length !== 4) return null
  let value = 0
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const byte = Number(part)
    if (byte > 255) return null
    value = value * 256 + byte
  }
  return value
}

/** True when an IP address (v4 or v6) is on the public internet. */
export function isPublicAddress(address: string): boolean {
  const v4 = v4ToNumber(address)
  if (v4 !== null) {
    return !BLOCKED_V4.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
      return (v4 & mask) >>> 0 === (base & mask) >>> 0
    })
  }
  const v6 = address.toLowerCase().replace(/^\[|\]$/g, '')
  if (!v6.includes(':')) return false
  // IPv4 written inside IPv6 (::ffff:10.0.0.1): judged as IPv4.
  const mapped = /(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(v6)
  if (mapped) return isPublicAddress(mapped[1]!)
  if (v6 === '::' || v6 === '::1') return false
  const first = parseInt(v6.split(':')[0] || '0', 16)
  if ((first & 0xfe00) === 0xfc00) return false // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return false // fe80::/10 link-local
  if ((first & 0xff00) === 0xff00) return false // ff00::/8 multicast
  if (first === 0x2001 && parseInt(v6.split(':')[1] || '0', 16) === 0x0db8) return false // documentation
  if (first === 0x0064 && v6.startsWith('64:ff9b:')) return false // NAT64 to private v4 unknowable
  return true
}

/**
 * A host a link may not name: localhost, a .local name, or an IP address that is
 * not public. (Names are checked again once resolved, by the server.)
 */
export function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    return true
  }
  const literal = v4ToNumber(host) !== null || host.includes(':')
  return literal && !isPublicAddress(host)
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

/**
 * Each `<name …>` tag of a page, up to its `>`. Found with indexOf rather than one
 * regular expression: a hostile page (thousands of "<meta" and no ">") would
 * otherwise make the match quadratic and hold the server for seconds.
 */
function* tags(html: string, name: 'meta' | 'title') {
  const start = new RegExp(`<${name}\\b`, 'gi')
  for (let match = start.exec(html); match; match = start.exec(html)) {
    const end = html.indexOf('>', match.index)
    if (end === -1) return
    yield { tag: html.slice(match.index, end + 1), end: end + 1 }
    start.lastIndex = end + 1
  }
}

/** The value of an attribute of one tag, between double or single quotes. */
function attribute(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)
  return match ? (match[1] ?? match[2]) : undefined
}

/** The title of an HTML page: og:title, else <title>; null if none. */
export function pageTitle(html: string): string | null {
  let raw: string | undefined
  for (const { tag } of tags(html, 'meta')) {
    if (attribute(tag, 'property')?.toLowerCase() !== 'og:title') continue
    raw = attribute(tag, 'content')
    if (raw !== undefined) break
  }
  if (raw === undefined) {
    const open = tags(html, 'title').next().value
    if (open) {
      const close = /<\/title\s*>/gi
      close.lastIndex = open.end
      const match = close.exec(html)
      if (match) raw = html.slice(open.end, match.index)
    }
  }
  if (!raw) return null
  const text = raw
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
      if (code[0] === '#') {
        const value =
          code[1]?.toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
        return Number.isFinite(value) && value > 0 && value < 0x110000
          ? String.fromCodePoint(value)
          : entity
      }
      return ENTITIES[code.toLowerCase()] ?? entity
    })
    .replace(/\s+/g, ' ')
    .trim()
  return text ? text.slice(0, 200) : null
}

export const EVIDENCE_TITLE_MAX = 200
