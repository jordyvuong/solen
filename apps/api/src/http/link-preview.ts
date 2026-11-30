import { lookup as dnsLookup, type LookupAddress } from 'node:dns'
import { request as httpRequest, type IncomingMessage } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { LookupFunction } from 'node:net'
import { isBlockedHost, isPublicAddress, pageTitle } from '@repo/core'

/** What the check found: the page answers, it exists but is private, or nothing answers. */
export type LinkStatus = 'ok' | 'restricted' | 'unreachable'

export interface LinkPreview {
  status: LinkStatus
  title: string | null
  host: string
}

const MAX_REDIRECTS = 3
const TIMEOUT_MS = 5000
/** Enough for the <head> of a page. */
const MAX_BYTES = 256 * 1024

const isLiteral = (host: string) => /^[\d.]+$/.test(host) || host.includes(':')
const bare = (host: string) => host.replace(/^\[|\]$/g, '')

/**
 * An http(s) address without credentials, to a host that is not local. An IP
 * written in the link is judged here: Node connects to it without any lookup.
 */
export function checkLinkUrl(
  input: string,
  isAllowed: (address: string) => boolean = isPublicAddress,
): URL | null {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (url.username || url.password) return null
  const host = bare(url.hostname)
  if (isLiteral(host)) return isAllowed(host) ? url : null
  if (isBlockedHost(host)) return null
  return url
}

/**
 * Resolves the name, and refuses it when any of its addresses is not public:
 * the connection is made to the address checked here, so a name cannot point to
 * a private server between the check and the request (DNS rebinding).
 */
function guardedLookup(isAllowed: (address: string) => boolean): LookupFunction {
  return (hostname, options, callback) => {
    dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error, '', 0)
      const list = addresses as unknown as LookupAddress[]
      if (list.length === 0 || list.some((entry) => !isAllowed(entry.address))) {
        return callback(Object.assign(new Error('blocked address'), { code: 'EBLOCKED' }), '', 0)
      }
      if (options.all)
        return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list)
      callback(null, list[0]!.address, list[0]!.family)
    })
  }
}

function get(
  url: URL,
  lookup: LookupFunction,
  isAllowed: (address: string) => boolean,
  signal: AbortSignal,
) {
  return new Promise<IncomingMessage>((resolve, reject) => {
    // No lookup happens for an IP: checked here, at each hop.
    const host = bare(url.hostname)
    if (isLiteral(host) && !isAllowed(host)) return reject(new Error('blocked address'))
    const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)(
      url,
      {
        method: 'GET',
        lookup,
        signal,
        headers: {
          'User-Agent': 'Ariane (vérification de lien)',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
        },
      },
      resolve,
    )
    request.on('error', reject)
    request.end()
  })
}

async function readHead(response: IncomingMessage) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of response) {
    chunks.push(chunk as Buffer)
    size += (chunk as Buffer).length
    if (size >= MAX_BYTES) break
  }
  response.destroy()
  return Buffer.concat(chunks).subarray(0, MAX_BYTES).toString('utf8')
}

/**
 * Opens a link given as a proof, as a visitor would: does it answer, and what is
 * its title? Never a private address (checked at each redirect, on the resolved
 * address), at most 3 redirects, 5 seconds and 256 KB read. `isAllowed` is for
 * tests only, to reach a local server.
 */
export async function previewLink(
  input: URL,
  { isAllowed = isPublicAddress }: { isAllowed?: (address: string) => boolean } = {},
): Promise<LinkPreview> {
  const lookup = guardedLookup(isAllowed)
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  let url = input
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const response = await get(url, lookup, isAllowed, signal)
      const status = response.statusCode ?? 0
      const location = response.headers.location
      if (status >= 300 && status < 400 && location) {
        response.destroy()
        const next = checkLinkUrl(new URL(location, url).toString(), isAllowed)
        if (!next) return { status: 'unreachable', title: null, host: input.hostname }
        url = next
        continue
      }
      if (status === 401 || status === 403) {
        response.destroy()
        return { status: 'restricted', title: null, host: input.hostname }
      }
      if (status < 200 || status >= 300) {
        response.destroy()
        return { status: 'unreachable', title: null, host: input.hostname }
      }
      const html = /html/i.test(response.headers['content-type'] ?? '')
      const title = html ? pageTitle(await readHead(response)) : (response.destroy(), null)
      return { status: 'ok', title, host: input.hostname }
    }
  } catch {
    // Timeout, refused, blocked address, bad certificate: not reachable from here.
  }
  return { status: 'unreachable', title: null, host: input.hostname }
}
