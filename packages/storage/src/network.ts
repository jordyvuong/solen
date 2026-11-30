import { lookup as dnsLookup, type LookupAddress } from 'node:dns'
import type { LookupFunction } from 'node:net'

/**
 * Resolves the name, and refuses it when any of its addresses is not allowed:
 * the connection is made to the address checked here, so a name cannot point to
 * a private server between the check and the request (DNS rebinding).
 */
export function guardedLookup(isAllowed: (address: string) => boolean): LookupFunction {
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
