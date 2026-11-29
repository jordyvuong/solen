import { createServer, type Server } from 'node:net'
import { Readable } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import { createClamavScanner, ScannerUnavailableError } from './scanner'

const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'

let server: Server | undefined
afterEach(() => new Promise<void>((done) => (server ? server.close(() => done()) : done())))

/** A clamd stand-in: reads INSTREAM chunks, answers like clamd for the EICAR test file. */
function fakeClamd(answer?: (content: string) => string): Promise<string> {
  return new Promise((resolve) => {
    server = createServer((socket) => {
      let buffer = Buffer.alloc(0)
      let content = Buffer.alloc(0)
      let started = false
      socket.on('data', (data) => {
        buffer = Buffer.concat([buffer, data])
        if (!started) {
          const end = buffer.indexOf(0)
          if (end < 0) return
          expect(buffer.subarray(0, end).toString()).toBe('zINSTREAM')
          buffer = buffer.subarray(end + 1)
          started = true
        }
        while (buffer.length >= 4) {
          const size = buffer.readUInt32BE(0)
          if (size === 0) {
            const text = content.toString()
            socket.end(
              (answer?.(text) ??
                (text.includes('EICAR-STANDARD')
                  ? 'stream: Eicar-Test-Signature FOUND'
                  : 'stream: OK')) + '\0',
            )
            return
          }
          if (buffer.length < 4 + size) return
          content = Buffer.concat([content, buffer.subarray(4, 4 + size)])
          buffer = buffer.subarray(4 + size)
        }
      })
    })
    server.listen(0, '127.0.0.1', () => {
      const address = server!.address()
      resolve(`tcp://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`)
    })
  })
}

const body = (text: string) => Readable.from([Buffer.from(text)])

describe('ClamAV scanner', () => {
  it('passes a clean file and names what it finds in an infected one', async () => {
    const scanner = createClamavScanner(await fakeClamd())
    expect(await scanner.scan(body('bonjour'))).toEqual({ clean: true })
    expect(await scanner.scan(body(`prefix ${EICAR}`))).toEqual({
      clean: false,
      signature: 'Eicar-Test-Signature',
    })
  })

  it('sends a large file in chunks', async () => {
    const scanner = createClamavScanner(await fakeClamd())
    const big = 'a'.repeat(300 * 1024) + EICAR
    expect(await scanner.scan(body(big))).toMatchObject({ clean: false })
  })

  it('refuses to vouch for a file it could not check', async () => {
    const tooBig = createClamavScanner(await fakeClamd(() => 'INSTREAM size limit exceeded. ERROR'))
    await expect(tooBig.scan(body('x'))).rejects.toThrow(ScannerUnavailableError)
    const nobody = createClamavScanner('tcp://127.0.0.1:9')
    await expect(nobody.scan(body('x'))).rejects.toThrow(ScannerUnavailableError)
  })
})
