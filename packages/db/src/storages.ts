import { AsyncLocalStorage } from 'node:async_hooks'
import type { Readable } from 'node:stream'
import {
  allowPrivateNetworkFromEnv,
  createStorageFromConfig,
  storageConfigFromEnv,
  type StorageEnv,
  type Storage,
  type StorageConfig,
  type WrittenFile,
} from '@repo/storage'
import { eq } from 'drizzle-orm'
import type { Database } from './index'
import { decryptSecret } from './secrets'
import { organizationStorage, type StorageDriver, type StorageSettings } from './schema/settings'

/** Files cannot change while an organization's storage is being moved: the API answers 409. */
export class StorageMigratingError extends Error {
  constructor() {
    super('The storage is being migrated')
    this.name = 'StorageMigratingError'
  }
}

/** What the host of the installation decides (the environment), for every organization. */
export interface StorageHost {
  /** Imposed by STORAGE_DRIVER: then no organization chooses its own. Null: each one chooses. */
  imposed: StorageConfig | null
  /** The disk of the server (STORAGE_DIR): what an organization uses until it chooses. */
  defaultRoot: string
  allowPrivateNetwork: boolean
  /** Key of the stored secrets (BETTER_AUTH_SECRET). */
  serverSecret: string
}

/**
 * The host's choices from the environment (STORAGE_DRIVER, STORAGE_PRIVATE_NETWORK…).
 * Throws `StorageEnvError` when a variable of the chosen driver is missing.
 */
export function storageHostFromEnv(
  env: StorageEnv,
  { defaultRoot, serverSecret }: { defaultRoot: string; serverSecret: string },
): StorageHost {
  return {
    imposed: storageConfigFromEnv(env, defaultRoot),
    defaultRoot,
    allowPrivateNetwork: allowPrivateNetworkFromEnv(env),
    serverSecret,
  }
}

/** The row's storage, with the secret still encrypted. */
export interface StoredStorage {
  driver: StorageDriver
  config: StorageSettings
  secret: string | null
}

/** The context of an organization's storage secret (see `encryptSecret`). */
export const storageSecretContext = (organizationId: string) => `${organizationId}:storage`

const text = (value: unknown) => (typeof value === 'string' ? value : '')

/**
 * The driver configuration of a stored storage (`secret` is the encrypted one,
 * or the plain one when `plain` is given: a test of what is being typed).
 */
export function toStorageConfig(
  host: StorageHost,
  organizationId: string,
  stored: StoredStorage,
  plainSecret?: string,
): StorageConfig {
  const secret = () => {
    if (plainSecret !== undefined) return plainSecret
    if (!stored.secret) throw new Error('No secret stored')
    return decryptSecret(stored.secret, host.serverSecret, storageSecretContext(organizationId))
  }
  const { config } = stored
  switch (stored.driver) {
    case 'local':
      return { driver: 'local', root: host.defaultRoot }
    case 's3':
      return {
        driver: 's3',
        endpoint: text(config.endpoint),
        region: text(config.region) || 'us-east-1',
        bucket: text(config.bucket),
        accessKeyId: text(config.accessKeyId),
        secretAccessKey: secret(),
        forcePathStyle: config.forcePathStyle !== false,
        prefix: text(config.prefix) || undefined,
        allowPrivateNetwork: host.allowPrivateNetwork,
      }
    case 'webdav':
      return {
        driver: 'webdav',
        url: text(config.url),
        username: text(config.username),
        password: secret(),
        prefix: text(config.prefix) || undefined,
        allowPrivateNetwork: host.allowPrivateNetwork,
      }
  }
}

/** Anything that can run a query: the database or one of its transactions. */
type Queryable = Pick<Database, 'select'>

export interface StorageResolver {
  readonly host: StorageHost
  /** The storage in use by an organization (what it chose, else the host's). */
  forOrganization(organizationId: string): Promise<Storage>
  /** A storage built from a stored configuration (to test it, or to migrate to it). */
  build(organizationId: string, stored: StoredStorage, plainSecret?: string): Storage
  /**
   * Throws `StorageMigratingError` while the organization's files are being moved.
   * Call it in the transaction that changes files, after locking the project: it
   * takes a shared lock, so a migration starting meanwhile waits for the change.
   */
  assertWritable(tx: Queryable, organizationId: string): Promise<void>
  /**
   * Runs `fn` with `current` pointing at this organization's storage. The API
   * wraps each request in it, so the file routes can use `current` as a plain `Storage`.
   */
  runIn<T>(organizationId: string, fn: () => T): T
  /** A `Storage` that acts on the organization of the request (`runIn`). */
  readonly current: Storage
}

/** A storage that never changes: for tests, and for what only needs one disk. */
export function fixedStorages(storage: Storage, host?: Partial<StorageHost>): StorageResolver {
  return {
    host: {
      imposed: null,
      defaultRoot: '',
      allowPrivateNetwork: true,
      serverSecret: '',
      ...host,
    },
    forOrganization: async () => storage,
    build: () => storage,
    assertWritable: async () => {},
    runIn: (_organizationId, fn) => fn(),
    current: storage,
  }
}

export function createStorageResolver(db: Database, host: StorageHost): StorageResolver {
  const context = new AsyncLocalStorage<string>()
  /** Drivers already built, by what they were built from: a new `version` builds a new one. */
  const built = new Map<string, Storage>()
  const buildOnce = (key: string, config: () => StorageConfig) => {
    let storage = built.get(key)
    if (!storage) {
      storage = createStorageFromConfig(config())
      built.set(key, storage)
    }
    return storage
  }
  const imposed = host.imposed ? buildOnce('imposed', () => host.imposed!) : null
  const fallback = () => buildOnce('default', () => ({ driver: 'local', root: host.defaultRoot }))

  async function forOrganization(organizationId: string): Promise<Storage> {
    if (imposed) return imposed
    const [row] = await db
      .select({
        driver: organizationStorage.driver,
        config: organizationStorage.config,
        secret: organizationStorage.secret,
        version: organizationStorage.version,
      })
      .from(organizationStorage)
      .where(eq(organizationStorage.organizationId, organizationId))
    if (!row || row.driver === 'local') return fallback()
    return buildOnce(`${organizationId}:${row.version}`, () =>
      toStorageConfig(host, organizationId, row),
    )
  }

  const here = (): string => {
    const organizationId = context.getStore()
    if (!organizationId) throw new Error('No organization in this context: use runIn')
    return organizationId
  }
  const delegate = async <T>(use: (storage: Storage) => Promise<T>) =>
    use(await forOrganization(here()))

  const current: Storage = {
    write: (
      key: string,
      content: Readable,
      options?: { maxBytes?: number },
    ): Promise<WrittenFile> => delegate((storage) => storage.write(key, content, options)),
    read: (key) => delegate((storage) => storage.read(key)),
    stat: (key) => delegate((storage) => storage.stat(key)),
    move: (from, to) => delegate((storage) => storage.move(from, to)),
    remove: (key) => delegate((storage) => storage.remove(key)),
  }

  return {
    host,
    forOrganization,
    build: (organizationId, stored, plainSecret) =>
      createStorageFromConfig(toStorageConfig(host, organizationId, stored, plainSecret)),
    async assertWritable(tx, organizationId) {
      if (imposed) return
      const [row] = await tx
        .select({ status: organizationStorage.status })
        .from(organizationStorage)
        .where(eq(organizationStorage.organizationId, organizationId))
        .for('share')
      if (row?.status === 'migrating') throw new StorageMigratingError()
    },
    runIn: (organizationId, fn) => context.run(organizationId, fn),
    current,
  }
}
