import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { describeStorage } from './contract'
import { FileTooLargeError } from './index'
import { createLocalStorage } from './local'

describeStorage('local', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ariane-storage-'))
  return {
    storage: createLocalStorage(root),
    cleanup: () => rm(root, { recursive: true, force: true }),
  }
})

describe('local storage, on the disk', () => {
  it('keeps the files in the same tree as their keys, and nothing in .tmp', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ariane-storage-'))
    try {
      const storage = createLocalStorage(root)
      await storage.write('projets/RSW/Livrables/brief.txt', Readable.from([Buffer.from('salut')]))
      expect(await readFile(join(root, 'projets/RSW/Livrables/brief.txt'), 'utf8')).toBe('salut')
      await expect(
        storage.write('a/big.bin', Readable.from([Buffer.from('0123456789')]), { maxBytes: 5 }),
      ).rejects.toThrow(FileTooLargeError)
      expect(await readdir(join(root, '.tmp'))).toEqual([])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
