import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { Agent as HttpAgent } from 'node:http'
import { Agent as HttpsAgent } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Readable } from 'node:stream'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { isPublicAddress } from '@repo/core'
import { createClient, type FileStat, type WebDAVClient } from 'webdav'
import type { Storage } from './index'
import { assertKey, FileTooLargeError, StorageNotFoundError } from './keys'
import { guardedLookup } from './network'

export interface WebdavConfig {
  /** Root of the share, e.g. `https://cloud.example.com/remote.php/dav/files/ariane`. */
  url: string
  username: string
  password: string
  /** Everything is kept under this folder of the share. */
  prefix?: string
  /** False refuses a server on a private network (default: allowed, for a NAS or a Nextcloud). */
  allowPrivateNetwork?: boolean
}

/** Uploads wait here, beside the others so the final MOVE stays on the same share. */
const TEMP_DIR = '.tmp'

const statusOf = (error: unknown) => (error as { status?: number }).status

/**
 * A WebDAV share (Nextcloud, Synology, QNAP…). The tree is the same as on the
 * disk. A write goes to `.tmp/` first, then is moved into place, so a cut never
 * leaves half a file under its real name.
 */
export function createWebdavStorage(config: WebdavConfig): Storage {
  const prefix = (config.prefix ?? '').replace(/^\/+|\/+$/g, '')
  const lookup = config.allowPrivateNetwork === false ? guardedLookup(isPublicAddress) : undefined
  const client: WebDAVClient = createClient(config.url, {
    username: config.username,
    password: config.password,
    ...(lookup
      ? { httpAgent: new HttpAgent({ lookup }), httpsAgent: new HttpsAgent({ lookup }) }
      : {}),
  })

  const pathOf = (key: string) => {
    assertKey(key)
    return `/${prefix ? `${prefix}/` : ''}${key}`
  }
  const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/')) || '/'

  async function ensureParent(path: string) {
    const parent = parentOf(path)
    if (parent !== '/') await client.createDirectory(parent, { recursive: true })
  }

  async function statOf(path: string): Promise<FileStat | null> {
    try {
      return (await client.stat(path)) as FileStat
    } catch (error) {
      if (statusOf(error) === 404) return null
      throw error
    }
  }

  return {
    async write(key, content, { maxBytes } = {}) {
      const target = pathOf(key)
      const temp = pathOf(`${TEMP_DIR}/${randomUUID()}`)
      // The size must be known before the PUT: many NAS refuse a chunked upload.
      const folder = await mkdtemp(join(tmpdir(), 'ariane-webdav-'))
      const local = join(folder, 'upload')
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
        await pipeline(content, measure, createWriteStream(local))
        await ensureParent(temp)
        await client.putFileContents(temp, createReadStream(local), {
          contentLength: size,
          overwrite: true,
        })
        await ensureParent(target)
        await client.moveFile(temp, target)
      } catch (error) {
        await client.deleteFile(temp).catch(() => undefined)
        throw error
      } finally {
        await rm(folder, { recursive: true, force: true })
      }
      return { size, sha256: hash.digest('hex') }
    },

    async read(key) {
      const path = pathOf(key)
      // Fails here, not later in the stream, when there is no such file.
      const info = await statOf(path)
      if (!info || info.type === 'directory') throw new StorageNotFoundError(key)
      return client.createReadStream(path) as Readable
    },

    async stat(key) {
      const info = await statOf(pathOf(key))
      if (!info) return null
      return { size: info.type === 'directory' ? 0 : info.size }
    },

    async move(from, to) {
      const target = pathOf(to)
      await ensureParent(target)
      try {
        await client.moveFile(pathOf(from), target)
      } catch (error) {
        if (statusOf(error) === 404) throw new StorageNotFoundError(from)
        throw error
      }
    },

    async remove(key) {
      try {
        await client.deleteFile(pathOf(key))
      } catch (error) {
        if (statusOf(error) !== 404) throw error
      }
    },
  }
}
