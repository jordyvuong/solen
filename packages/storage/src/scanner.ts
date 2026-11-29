import { connect } from 'node:net'
import type { Readable } from 'node:stream'

/** What the antivirus says about a file. */
export type ScanResult = { clean: true } | { clean: false; signature: string }

/** Checks a file before it joins a project (ADR 0006). */
export interface Scanner {
  /** Rejects when the antivirus cannot answer: no file goes in unchecked. */
  scan(content: Readable): Promise<ScanResult>
}

export class ScannerUnavailableError extends Error {
  constructor(cause: unknown) {
    super('Antivirus unavailable', { cause })
    this.name = 'ScannerUnavailableError'
  }
}

/** clamd's own limit is 25 MB by default (StreamMaxLength): raise it to FILE_MAX_MB on the server. */
const CHUNK = 64 * 1024

/**
 * ClamAV, through clamd's INSTREAM command over TCP (`tcp://clamav:3310`): the
 * file goes in chunks, each prefixed with its length, then an empty chunk; clamd
 * answers "stream: OK" or "stream: <signature> FOUND".
 */
export function createClamavScanner(url: string, { timeoutMs = 120_000 } = {}): Scanner {
  const { hostname, port } = new URL(url)
  return {
    scan(content) {
      return new Promise<ScanResult>((resolve, reject) => {
        const socket = connect({ host: hostname, port: Number(port || 3310) })
        let reply = ''
        let settled = false
        const fail = (error: unknown) => {
          if (settled) return
          settled = true
          socket.destroy()
          content.destroy()
          reject(new ScannerUnavailableError(error))
        }
        socket.setTimeout(timeoutMs, () => fail(new Error('clamd timed out')))
        socket.on('error', fail)
        socket.on('data', (data) => {
          reply += data.toString('utf8')
        })
        socket.on('end', () => {
          if (settled) return
          settled = true
          const answer = reply.replace(/\0/g, '').trim()
          const found = /^stream: (.+) FOUND$/.exec(answer)
          if (answer === 'stream: OK') resolve({ clean: true })
          else if (found) resolve({ clean: false, signature: found[1]! })
          // "INSTREAM size limit exceeded", or anything unexpected: not checked, so not accepted.
          else reject(new ScannerUnavailableError(new Error(`clamd: ${answer}`)))
        })
        socket.on('connect', async () => {
          try {
            socket.write('zINSTREAM\0')
            for await (const piece of content) {
              const buffer = Buffer.isBuffer(piece) ? piece : Buffer.from(piece as Uint8Array)
              for (let offset = 0; offset < buffer.length; offset += CHUNK) {
                const chunk = buffer.subarray(offset, offset + CHUNK)
                const size = Buffer.alloc(4)
                size.writeUInt32BE(chunk.length)
                if (!socket.write(Buffer.concat([size, chunk]))) {
                  await new Promise((done) => socket.once('drain', done))
                }
                if (settled) return
              }
            }
            socket.end(Buffer.alloc(4))
          } catch (error) {
            fail(error)
          }
        })
      })
    },
  }
}

/**
 * No antivirus: every file passes. Only for automated tests, which cannot load
 * ClamAV's signatures (FILE_SCAN=off); the API says so loudly at startup.
 */
export const noScanner: Scanner = {
  async scan(content) {
    content.resume()
    return { clean: true }
  },
}
