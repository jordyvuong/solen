import { Readable } from 'node:stream'
import { text } from 'node:stream/consumers'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FileTooLargeError, InvalidKeyError, StorageNotFoundError, type Storage } from './index'

const body = (value: string) => Readable.from([Buffer.from(value)])

/**
 * What every driver must do the same way: the checks run on the disk, on S3 and
 * on WebDAV. `make` returns a storage on a fresh, empty place and how to clean it.
 */
export function describeStorage(
  name: string,
  make: () => Promise<{ storage: Storage; cleanup: () => Promise<void> }>,
  options: { skip?: boolean } = {},
) {
  describe.skipIf(options.skip)(`${name} storage`, () => {
    let storage: Storage
    let cleanup: () => Promise<void>

    beforeEach(async () => {
      ;({ storage, cleanup } = await make())
    })
    afterEach(() => cleanup())

    it('writes a file in a readable tree, with its size and fingerprint', async () => {
      const written = await storage.write(
        'projets/RSW Refonte/Livrables/brief é.txt',
        body('bonjour'),
      )
      expect(written).toEqual({
        size: 7,
        sha256: '2cb4b1431b84ec15d35ed83bb927e27e8967d75f4bcd9cc4b25c8d879ae23e18',
      })
      expect(await text(await storage.read('projets/RSW Refonte/Livrables/brief é.txt'))).toBe(
        'bonjour',
      )
    })

    it('stops past the size limit and leaves nothing behind', async () => {
      await expect(storage.write('a/big.bin', body('0123456789'), { maxBytes: 5 })).rejects.toThrow(
        FileTooLargeError,
      )
      expect(await storage.stat('a/big.bin')).toBeNull()
      expect(await storage.stat('a')).toBeNull()
    })

    it('replaces a file only once the new one is complete', async () => {
      await storage.write('a/f.txt', body('v1'))
      await storage.write('a/f.txt', body('v2'))
      expect(await text(await storage.read('a/f.txt'))).toBe('v2')
    })

    it('keeps the old file when an overwrite fails', async () => {
      await storage.write('a/f.txt', body('v1'))
      await expect(storage.write('a/f.txt', body('0123456789'), { maxBytes: 5 })).rejects.toThrow(
        FileTooLargeError,
      )
      expect(await text(await storage.read('a/f.txt'))).toBe('v1')
    })

    it('says what it holds: a file, a folder, or nothing', async () => {
      await storage.write('p/Livrables/x.txt', body('xyz'))
      expect(await storage.stat('p/Livrables/x.txt')).toEqual({ size: 3 })
      expect(await storage.stat('p/Livrables')).toEqual({ size: 0 })
      expect(await storage.stat('p/Autre')).toBeNull()
      expect(await storage.stat('p/Livrables/y.txt')).toBeNull()
    })

    it('moves a file, creating the folders it goes to', async () => {
      await storage.write('p/Livrables/x.txt', body('x'))
      await storage.move('p/Livrables/x.txt', 'p/.versions/1/x.txt')
      expect(await storage.stat('p/Livrables/x.txt')).toBeNull()
      expect(await text(await storage.read('p/.versions/1/x.txt'))).toBe('x')
    })

    it('moves a whole folder with everything under it', async () => {
      await storage.write('p/Livrables/x.txt', body('x'))
      await storage.write('p/Livrables/Sous/y.txt', body('y'))
      await storage.move('p/Livrables', 'p/.corbeille/1/Livrables')
      expect(await storage.stat('p/Livrables')).toBeNull()
      expect(await text(await storage.read('p/.corbeille/1/Livrables/x.txt'))).toBe('x')
      expect(await text(await storage.read('p/.corbeille/1/Livrables/Sous/y.txt'))).toBe('y')
      await storage.move('p', 'q')
      expect(await storage.stat('p')).toBeNull()
      expect(await storage.stat('q/.corbeille/1/Livrables/Sous/y.txt')).toEqual({ size: 1 })
    })

    it('does not mistake a name that starts like a folder for its content', async () => {
      await storage.write('p/doc/a.txt', body('a'))
      await storage.write('p/doc2/b.txt', body('b'))
      await storage.move('p/doc', 'p/moved')
      expect(await storage.stat('p/doc2/b.txt')).toEqual({ size: 1 })
      await storage.remove('p/moved')
      expect(await storage.stat('p/doc2/b.txt')).toEqual({ size: 1 })
    })

    it('removes a file or a folder, and nothing there is no error', async () => {
      await storage.write('q/a/x.txt', body('x'))
      await storage.write('q/b.txt', body('b'))
      await storage.remove('q/b.txt')
      expect(await storage.stat('q/b.txt')).toBeNull()
      await storage.remove('q')
      expect(await storage.stat('q/a/x.txt')).toBeNull()
      expect(await storage.stat('q')).toBeNull()
      await storage.remove('q')
    })

    it('raises StorageNotFoundError when reading nothing', async () => {
      await expect(storage.read('nothing/here')).rejects.toThrow(StorageNotFoundError)
    })

    it('refuses keys that leave its root', async () => {
      for (const key of ['../x', 'a/../../x', '/etc/passwd', 'a//b', '', 'a/\u0000']) {
        await expect(storage.write(key, body('x'))).rejects.toThrow(InvalidKeyError)
      }
    })
  })
}
