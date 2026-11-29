import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { text } from 'node:stream/consumers'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FileTooLargeError, InvalidKeyError, type Storage } from './index'
import { createLocalStorage } from './local'

let root: string
let storage: Storage

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'ariane-storage-'))
  storage = createLocalStorage(root)
})
afterEach(() => rm(root, { recursive: true, force: true }))

const body = (value: string) => Readable.from([Buffer.from(value)])

describe('local storage', () => {
  it('writes a file in a readable tree, with its size and fingerprint', async () => {
    const written = await storage.write('projets/RSW Refonte/Livrables/brief.txt', body('bonjour'))
    expect(written).toEqual({
      size: 7,
      sha256: '2cb4b1431b84ec15d35ed83bb927e27e8967d75f4bcd9cc4b25c8d879ae23e18',
    })
    expect(await readFile(join(root, 'projets/RSW Refonte/Livrables/brief.txt'), 'utf8')).toBe(
      'bonjour',
    )
    expect(await text(await storage.read('projets/RSW Refonte/Livrables/brief.txt'))).toBe(
      'bonjour',
    )
    // Nothing left in the temporary folder.
    expect(await readdir(join(root, '.tmp'))).toEqual([])
  })

  it('stops past the size limit and leaves nothing behind', async () => {
    await expect(storage.write('a/big.bin', body('0123456789'), { maxBytes: 5 })).rejects.toThrow(
      FileTooLargeError,
    )
    expect(await storage.stat('a/big.bin')).toBeNull()
    expect(await readdir(join(root, '.tmp'))).toEqual([])
  })

  it('replaces a file only once the new one is complete', async () => {
    await storage.write('a/f.txt', body('v1'))
    await storage.write('a/f.txt', body('v2'))
    expect(await text(await storage.read('a/f.txt'))).toBe('v2')
  })

  it('moves and removes files and whole folders', async () => {
    await storage.write('p/Livrables/x.txt', body('x'))
    await storage.move('p/Livrables/x.txt', 'p/.versions/1/x.txt')
    expect(await storage.stat('p/Livrables/x.txt')).toBeNull()
    expect(await storage.stat('p/.versions/1/x.txt')).toEqual({ size: 1 })
    await storage.move('p', 'q')
    expect(await storage.stat('q/.versions/1/x.txt')).toEqual({ size: 1 })
    await storage.remove('q')
    expect(await storage.stat('q/.versions/1/x.txt')).toBeNull()
    await storage.remove('q') // Nothing there: no error.
  })

  it('refuses keys that leave its root', async () => {
    for (const key of ['../x', 'a/../../x', '/etc/passwd', 'a//b', '', 'a/\u0000']) {
      await expect(storage.write(key, body('x'))).rejects.toThrow(InvalidKeyError)
    }
    await expect(storage.read('nothing/here')).rejects.toThrow()
  })
})
