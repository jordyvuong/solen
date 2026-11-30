import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import type { Readable } from 'node:stream'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { Storage } from './index'
import { assertKey, FileTooLargeError, InvalidKeyError, StorageNotFoundError } from './keys'

/** Temporary files, beside the others so the final rename stays on one disk. */
const TEMP_DIR = '.tmp'

/**
 * The server's own disk (the default): files under `root`, in the same tree as
 * their keys. Writes go to `root/.tmp` first, then are renamed into place.
 */
export function createLocalStorage(root: string): Storage {
  const base = resolve(root)

  function pathOf(key: string) {
    const path = resolve(base, ...assertKey(key))
    // assertKey already refuses "..": this guards against anything it missed.
    if (!path.startsWith(base + sep)) throw new InvalidKeyError(key)
    return path
  }

  return {
    async write(key, content, { maxBytes } = {}) {
      const path = pathOf(key)
      const temp = join(base, TEMP_DIR, randomUUID())
      await mkdir(dirname(temp), { recursive: true })
      const hash = createHash('sha256')
      let size = 0
      const measure = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          size += chunk.length
          if (maxBytes !== undefined && size > maxBytes) {
            callback(new FileTooLargeError(maxBytes))
            return
          }
          hash.update(chunk)
          callback(null, chunk)
        },
      })
      try {
        // flush: the bytes are on the disk before the rename makes them visible.
        await pipeline(content, measure, createWriteStream(temp, { flush: true }))
        await mkdir(dirname(path), { recursive: true })
        await rename(temp, path)
      } catch (error) {
        await rm(temp, { force: true })
        throw error
      }
      return { size, sha256: hash.digest('hex') }
    },

    async read(key) {
      const path = pathOf(key)
      // Fails here, not later in the stream, when there is no such file.
      try {
        await stat(path)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new StorageNotFoundError(key)
        throw error
      }
      return createReadStream(path) as Readable
    },

    async stat(key) {
      try {
        const info = await stat(pathOf(key))
        return { size: info.isDirectory() ? 0 : info.size }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw error
      }
    },

    async move(from, to) {
      const target = pathOf(to)
      await mkdir(dirname(target), { recursive: true })
      await rename(pathOf(from), target)
    },

    async remove(key) {
      await rm(pathOf(key), { recursive: true, force: true })
    },
  }
}
