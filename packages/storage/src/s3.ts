import { createHash } from 'node:crypto'
import { Agent as HttpAgent } from 'node:http'
import { Agent as HttpsAgent } from 'node:https'
import { Readable, Transform } from 'node:stream'
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  S3Client,
  type _Object,
} from '@aws-sdk/client-s3'
import { Upload } from '@aws-sdk/lib-storage'
import { NodeHttpHandler } from '@smithy/node-http-handler'
import { isPublicAddress } from '@repo/core'
import type { Storage } from './index'
import { assertKey, FileTooLargeError, StorageNotFoundError } from './keys'
import { guardedLookup } from './network'

export interface S3Config {
  endpoint: string
  region: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
  /** MinIO, OVH and most S3-compatible servers want `endpoint/bucket/key`. */
  forcePathStyle?: boolean
  /** Everything is kept under this prefix of the bucket. */
  prefix?: string
  /** False refuses a server on a private network (default: allowed, for a NAS or a MinIO). */
  allowPrivateNetwork?: boolean
}

/** CopyObject stops at 5 GiB: above it, the object goes through the server. */
const COPY_LIMIT = 5 * 1024 ** 3
const DELETE_BATCH = 1000

const isMissing = (error: unknown) => {
  const { name, $metadata } = error as { name?: string; $metadata?: { httpStatusCode?: number } }
  return name === 'NoSuchKey' || name === 'NotFound' || $metadata?.httpStatusCode === 404
}

/**
 * An S3-compatible bucket (MinIO, OVH, Scaleway, AWS). Keys become object keys
 * as they are, under the optional prefix, so the tree stays readable with any
 * S3 browser. S3 has no folders: moving or removing one acts on every object
 * under its prefix.
 */
export function createS3Storage(config: S3Config): Storage {
  const prefix = (config.prefix ?? '').replace(/^\/+|\/+$/g, '')
  const lookup = config.allowPrivateNetwork === false ? guardedLookup(isPublicAddress) : undefined
  const client = new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: config.forcePathStyle ?? true,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    ...(lookup
      ? {
          requestHandler: new NodeHttpHandler({
            httpAgent: new HttpAgent({ lookup }),
            httpsAgent: new HttpsAgent({ lookup }),
          }),
        }
      : {}),
  })
  const Bucket = config.bucket

  const objectKey = (key: string) => {
    assertKey(key)
    return prefix ? `${prefix}/${key}` : key
  }
  /** Prefix of everything under a folder key, with its trailing slash. */
  const folderPrefix = (key: string) => `${objectKey(key)}/`

  async function* listAll(listPrefix: string): AsyncGenerator<_Object> {
    let token: string | undefined
    do {
      const page = await client.send(
        new ListObjectsV2Command({ Bucket, Prefix: listPrefix, ContinuationToken: token }),
      )
      for (const object of page.Contents ?? []) yield object
      token = page.IsTruncated ? page.NextContinuationToken : undefined
    } while (token)
  }

  async function deleteKeys(keys: string[]) {
    for (let index = 0; index < keys.length; index += DELETE_BATCH) {
      const result = await client.send(
        new DeleteObjectsCommand({
          Bucket,
          Delete: {
            Objects: keys.slice(index, index + DELETE_BATCH).map((Key) => ({ Key })),
            Quiet: true,
          },
        }),
      )
      if (result.Errors?.length) {
        throw new Error(
          `S3 refused to delete ${result.Errors[0]!.Key}: ${result.Errors[0]!.Message}`,
        )
      }
    }
  }

  /** Copies one object, or streams it through the server when it is too big for CopyObject. */
  async function copyObject(from: string, to: string, size: number) {
    if (size <= COPY_LIMIT) {
      await client.send(
        new CopyObjectCommand({
          Bucket,
          Key: to,
          // The source is "bucket/key", URL-encoded segment by segment.
          CopySource: `${Bucket}/${from.split('/').map(encodeURIComponent).join('/')}`,
        }),
      )
      return
    }
    const source = await client.send(new GetObjectCommand({ Bucket, Key: from }))
    const upload = new Upload({
      client,
      params: { Bucket, Key: to, Body: source.Body as Readable },
    })
    await upload.done()
  }

  return {
    async write(key, content, { maxBytes } = {}) {
      const Key = objectKey(key)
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
      // An error on the source or past the limit must reach the upload too.
      content.on('error', (error) => measure.destroy(error))
      const upload = new Upload({
        client,
        params: { Bucket, Key, Body: content.pipe(measure) },
      })
      try {
        // The object only appears once the (multipart) upload is complete.
        await upload.done()
      } catch (error) {
        await upload.abort().catch(() => undefined)
        // An abort leaves no object; a failed overwrite leaves the old one, as on a disk.
        throw error
      }
      return { size, sha256: hash.digest('hex') }
    },

    async read(key) {
      try {
        const result = await client.send(new GetObjectCommand({ Bucket, Key: objectKey(key) }))
        return result.Body as Readable
      } catch (error) {
        if (isMissing(error)) throw new StorageNotFoundError(key)
        throw error
      }
    },

    async stat(key) {
      try {
        const head = await client.send(new HeadObjectCommand({ Bucket, Key: objectKey(key) }))
        return { size: head.ContentLength ?? 0 }
      } catch (error) {
        if (!isMissing(error)) throw error
      }
      // No such object: a folder if anything lives under it.
      const page = await client.send(
        new ListObjectsV2Command({ Bucket, Prefix: folderPrefix(key), MaxKeys: 1 }),
      )
      return (page.KeyCount ?? 0) > 0 ? { size: 0 } : null
    },

    async move(from, to) {
      const source = objectKey(from)
      const target = objectKey(to)
      const copied: string[] = []
      try {
        // A file...
        let isFile = true
        let size = 0
        try {
          const head = await client.send(new HeadObjectCommand({ Bucket, Key: source }))
          size = head.ContentLength ?? 0
        } catch (error) {
          if (!isMissing(error)) throw error
          isFile = false
        }
        if (isFile) {
          await copyObject(source, target, size)
          copied.push(target)
          await client.send(new DeleteObjectCommand({ Bucket, Key: source }))
          return
        }
        // ...or a folder: every object under it. Sources go only after all copies.
        const sources: string[] = []
        for await (const object of listAll(`${source}/`)) {
          const destination = `${target}/${object.Key!.slice(source.length + 1)}`
          await copyObject(object.Key!, destination, object.Size ?? 0)
          copied.push(destination)
          sources.push(object.Key!)
        }
        if (sources.length === 0) throw new StorageNotFoundError(from)
        await deleteKeys(sources)
      } catch (error) {
        // Leave the sources as they were: undo the copies already made.
        await deleteKeys(copied).catch(() => undefined)
        throw error
      }
    },

    async remove(key) {
      const Key = objectKey(key)
      await client.send(new DeleteObjectCommand({ Bucket, Key }))
      const keys: string[] = []
      for await (const object of listAll(`${Key}/`)) keys.push(object.Key!)
      await deleteKeys(keys)
    },
  }
}
