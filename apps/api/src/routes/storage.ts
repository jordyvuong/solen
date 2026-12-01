import { createHash, randomUUID } from 'node:crypto'
import { statfs } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { text as readText } from 'node:stream/consumers'
import { canManageOrganization, isDiskNearlyFull, STORAGE_MIGRATION_STALE_MS } from '@repo/core'
import {
  encryptSecret,
  schema,
  storageSecretContext,
  type Database,
  type StorageResolver,
  type StoredStorage,
} from '@repo/db'
import type { Storage, StorageConfig } from '@repo/storage'
import { eq, sql } from 'drizzle-orm'
import { Router } from 'express'
import { z } from 'zod'
import type { AuditLogger } from '../audit'
import { HttpError, parseBody } from '../http/errors'
import { activeRole, sessionOf } from '../http/session'
import type { Publish } from './projects'

const optionalText = (max: number) =>
  z
    .string()
    .max(max)
    .optional()
    .transform((value) => value?.trim() || undefined)
const required = (max: number) => z.string().trim().min(1).max(max)

/** A storage as the admin types it: the secret may be left empty to keep the stored one. */
const storageBody = z.discriminatedUnion('driver', [
  z.object({ driver: z.literal('local') }),
  z.object({
    driver: z.literal('s3'),
    endpoint: z.url().max(300),
    region: optionalText(60),
    bucket: required(100),
    accessKeyId: required(200),
    secretAccessKey: optionalText(300),
    forcePathStyle: z.boolean().default(true),
    prefix: optionalText(200),
  }),
  z.object({
    driver: z.literal('webdav'),
    url: z.url().max(300),
    username: required(200),
    password: optionalText(300),
    prefix: optionalText(200),
  }),
])
type StorageBody = z.infer<typeof storageBody>

/** What is kept in the row apart from the secret, and the secret itself. */
function split(body: StorageBody): { stored: Omit<StoredStorage, 'secret'>; secret?: string } {
  switch (body.driver) {
    case 'local':
      return { stored: { driver: 'local', config: {} } }
    case 's3':
      return {
        stored: {
          driver: 's3',
          config: {
            endpoint: body.endpoint,
            region: body.region ?? 'us-east-1',
            bucket: body.bucket,
            accessKeyId: body.accessKeyId,
            forcePathStyle: body.forcePathStyle,
            prefix: body.prefix,
          },
        },
        secret: body.secretAccessKey,
      }
    case 'webdav':
      return {
        stored: {
          driver: 'webdav',
          config: { url: body.url, username: body.username, prefix: body.prefix },
        },
        secret: body.password,
      }
  }
}

/** Why a test failed, as a code the interface turns into a sentence. Never the raw error: it could reveal the network. */
function failureCode(error: unknown) {
  const { name, code, status, $metadata } = error as {
    name?: string
    code?: string
    status?: number
    $metadata?: { httpStatusCode?: number }
  }
  const http = status ?? $metadata?.httpStatusCode
  if (name === 'NoSuchBucket') return 'bucket_not_found'
  if (
    http === 401 ||
    http === 403 ||
    name === 'InvalidAccessKeyId' ||
    name === 'SignatureDoesNotMatch'
  ) {
    return 'unauthorized'
  }
  if (code === 'EBLOCKED') return 'blocked_address'
  if (http === 404) return 'not_found'
  if (['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN', 'ECONNRESET'].includes(code ?? '')) {
    return 'unreachable'
  }
  return 'unknown'
}

type TestResult = { ok: true } | { ok: false; step: 'write' | 'read' | 'remove'; code: string }

/** Writes, reads back and removes a small file: what the app will do with the storage. */
async function testStorage(storage: Storage): Promise<TestResult> {
  const key = `.ariane-test/${randomUUID()}`
  const content = randomUUID()
  let step: 'write' | 'read' | 'remove' = 'write'
  try {
    const written = await storage.write(key, Readable.from([Buffer.from(content)]))
    if (written.sha256 !== createHash('sha256').update(content).digest('hex')) {
      return { ok: false, step, code: 'mismatch' }
    }
    step = 'read'
    if ((await readText(await storage.read(key))) !== content) {
      return { ok: false, step, code: 'mismatch' }
    }
    step = 'remove'
    await storage.remove(key)
    return { ok: true }
  } catch (error) {
    await storage.remove(key).catch(() => undefined)
    return { ok: false, step, code: failureCode(error) }
  }
}

/** What an imposed (environment) storage shows: where, never the keys. */
function describeImposed(config: StorageConfig) {
  switch (config.driver) {
    case 'local':
      return {}
    case 's3':
      return {
        endpoint: config.endpoint,
        region: config.region,
        bucket: config.bucket,
        prefix: config.prefix,
      }
    case 'webdav':
      return { url: config.url, prefix: config.prefix }
  }
}

/**
 * The organization's file storage (ADR 0007), for its admins: what is in use, a test
 * of a storage being typed, and the switch, which moves the files when there are some.
 * Behind requireSession (app.ts).
 */
export function storageRouter({
  db,
  audit,
  storages,
  publish = () => {},
  enqueueStorageMigration,
}: {
  db: Database
  audit: AuditLogger
  storages?: StorageResolver
  publish?: Publish
  enqueueStorageMigration?: (job: { organizationId: string; startedBy: string }) => Promise<void>
}) {
  const router = Router()

  async function adminOf(res: Parameters<typeof sessionOf>[0]) {
    const session = sessionOf(res)
    const { organizationId, role } = await activeRole(db, session)
    if (!canManageOrganization(role)) throw new HttpError(403, 'forbidden')
    if (!storages || !enqueueStorageMigration) throw new HttpError(404, 'not_found')
    return { session, organizationId, storages, enqueue: enqueueStorageMigration }
  }

  async function rowOf(organizationId: string) {
    const [row] = await db
      .select()
      .from(schema.organizationStorage)
      .where(eq(schema.organizationStorage.organizationId, organizationId))
    return row
  }

  async function usage(organizationId: string, executor: Pick<Database, 'select'> = db) {
    const [row] = await executor
      .select({
        files: sql<number>`count(*)::int`,
        bytes: sql<number>`coalesce(sum(${schema.fileVersion.size}), 0)::float8`,
      })
      .from(schema.fileVersion)
      .where(eq(schema.fileVersion.organizationId, organizationId))
    return { files: row?.files ?? 0, bytes: row?.bytes ?? 0 }
  }

  /** The disk of the server, when that is where the files are: its size and what is left. */
  async function disk(root: string) {
    try {
      const info = await statfs(root)
      const total = info.blocks * info.bsize
      const free = info.bavail * info.bsize
      return { totalBytes: total, freeBytes: free, nearlyFull: isDiskNearlyFull(total, free) }
    } catch {
      return null
    }
  }

  async function view(organizationId: string, storages: StorageResolver) {
    const { host } = storages
    const row = await rowOf(organizationId)
    const imposed = host.imposed
    const driver = imposed?.driver ?? row?.driver ?? 'local'
    return {
      managedByEnv: Boolean(imposed),
      driver,
      config: imposed ? describeImposed(imposed) : (row?.config ?? {}),
      hasSecret: Boolean(row?.secret),
      status: imposed ? 'active' : (row?.status ?? 'active'),
      progress: {
        files: row?.progressFiles ?? 0,
        totalFiles: row?.totalFiles ?? 0,
        bytes: row?.progressBytes ?? 0,
        totalBytes: row?.totalBytes ?? 0,
      },
      target: row?.status === 'migrating' ? { driver: row.targetDriver } : null,
      error: row?.error ?? null,
      usage: await usage(organizationId),
      disk: driver === 'local' ? await disk(host.defaultRoot) : null,
      allowPrivateNetwork: host.allowPrivateNetwork,
    }
  }

  /** The storage the admin typed, ready to build: the stored secret fills an empty one. */
  async function resolveTyped(
    organizationId: string,
    storages: StorageResolver,
    body: StorageBody,
  ) {
    const { stored, secret } = split(body)
    const current = await rowOf(organizationId)
    // An empty secret keeps the stored one, only while the driver stays the same.
    const keep =
      !secret && current?.driver === stored.driver && current.secret ? current.secret : null
    if (stored.driver !== 'local' && !secret && !keep) throw new HttpError(400, 'secret_required')
    const encrypted =
      secret !== undefined
        ? encryptSecret(secret, storages.host.serverSecret, storageSecretContext(organizationId))
        : keep
    const full: StoredStorage = { ...stored, secret: encrypted }
    return { full, storage: storages.build(organizationId, full) }
  }

  router.get('/', async (_req, res) => {
    const { organizationId, storages } = await adminOf(res)
    res.json(await view(organizationId, storages))
  })

  router.post('/test', async (req, res) => {
    const body = parseBody(storageBody, req.body)
    const { organizationId, storages } = await adminOf(res)
    if (storages.host.imposed) throw new HttpError(409, 'storage_managed_by_env')
    const { storage } = await resolveTyped(organizationId, storages, body)
    res.json(await testStorage(storage))
  })

  /** Switches the storage: at once when there is no file, else by a migration the worker runs. */
  router.post('/', async (req, res) => {
    const body = parseBody(storageBody, req.body)
    const { session, organizationId, storages, enqueue } = await adminOf(res)
    if (storages.host.imposed) throw new HttpError(409, 'storage_managed_by_env')

    const { full, storage } = await resolveTyped(organizationId, storages, body)
    const tested = await testStorage(storage)
    if (!tested.ok) {
      res.status(422).json({ error: 'storage_test_failed', step: tested.step, code: tested.code })
      return
    }

    const entry = (
      action: 'storage.updated' | 'storage.migration_started',
      from: { driver: string; config: unknown },
      files: number,
    ) => ({
      action,
      organizationId,
      actorId: session.user.id,
      actorEmail: session.user.email,
      targetType: 'organization',
      targetId: organizationId,
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      // Never the secret.
      metadata: { from, to: { driver: full.driver, config: full.config }, files },
    })

    const outcome = await db.transaction(async (tx) => {
      await tx.insert(schema.organizationStorage).values({ organizationId }).onConflictDoNothing()
      // Exclusive: waits for the file changes under way (they hold the row shared).
      const [current] = await tx
        .select()
        .from(schema.organizationStorage)
        .where(eq(schema.organizationStorage.organizationId, organizationId))
        .for('update')
      if (!current) throw new HttpError(500, 'internal_error')
      const from = { driver: current.driver, config: current.config }

      if (current.status === 'migrating') {
        // A migration that stopped reporting is resumed; a live one is left alone.
        const stale = Date.now() - current.updatedAt.getTime() > STORAGE_MIGRATION_STALE_MS
        if (!stale) throw new HttpError(409, 'storage_migrating')
        return { kind: 'resume' as const }
      }

      const { files } = await usage(organizationId, tx)
      if (files === 0) {
        await tx
          .update(schema.organizationStorage)
          .set({
            driver: full.driver,
            config: full.config,
            secret: full.secret,
            version: sql`${schema.organizationStorage.version} + 1`,
            error: null,
          })
          .where(eq(schema.organizationStorage.organizationId, organizationId))
        await audit(entry('storage.updated', from, 0), tx)
        return { kind: 'switched' as const }
      }

      await tx
        .update(schema.organizationStorage)
        .set({
          status: 'migrating',
          targetDriver: full.driver,
          targetConfig: full.config,
          targetSecret: full.secret,
          progressFiles: 0,
          progressBytes: 0,
          totalFiles: files,
          error: null,
        })
        .where(eq(schema.organizationStorage.organizationId, organizationId))
      await audit(entry('storage.migration_started', from, files), tx)
      return { kind: 'migrating' as const }
    })

    if (outcome.kind !== 'switched') {
      await enqueue({ organizationId, startedBy: session.user.id })
    }
    publish(organizationId, { type: 'storage.changed' })
    res.status(outcome.kind === 'switched' ? 200 : 202).json(await view(organizationId, storages))
  })

  return router
}
