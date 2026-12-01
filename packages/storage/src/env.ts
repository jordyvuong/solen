import type { StorageConfig } from './factory'

/** The variables that choose the storage (`.env.example`); the API and the worker read the same. */
export type StorageEnv = Record<string, string | undefined>

/** A variable of the storage is missing or wrong: the message says which. */
export class StorageEnvError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StorageEnvError'
  }
}

const text = (value: string | undefined) => value?.trim() || undefined

/** STORAGE_PRIVATE_NETWORK=deny refuses a storage server on a private network (default: allowed). */
export function allowPrivateNetworkFromEnv(env: StorageEnv) {
  return text(env.STORAGE_PRIVATE_NETWORK) !== 'deny'
}

/**
 * Which storage the host chose in the environment, or null when it chose none
 * (`STORAGE_DRIVER` empty): each organization then picks its own in the settings.
 * `localRoot` is the folder of the `local` driver (`STORAGE_DIR`).
 */
export function storageConfigFromEnv(env: StorageEnv, localRoot: string): StorageConfig | null {
  const driver = text(env.STORAGE_DRIVER)
  if (!driver) return null
  const allowPrivateNetwork = allowPrivateNetworkFromEnv(env)
  const need = (names: string[]) => {
    const missing = names.filter((name) => !text(env[name]))
    if (missing.length > 0) {
      throw new StorageEnvError(`STORAGE_DRIVER=${driver} needs ${missing.join(', ')}`)
    }
  }
  switch (driver) {
    case 'local':
      return { driver, root: localRoot }
    case 's3':
      need(['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'])
      return {
        driver,
        endpoint: text(env.S3_ENDPOINT)!,
        region: text(env.S3_REGION) ?? 'us-east-1',
        bucket: text(env.S3_BUCKET)!,
        accessKeyId: text(env.S3_ACCESS_KEY_ID)!,
        secretAccessKey: text(env.S3_SECRET_ACCESS_KEY)!,
        forcePathStyle: text(env.S3_FORCE_PATH_STYLE) !== 'false',
        prefix: text(env.S3_PREFIX),
        allowPrivateNetwork,
      }
    case 'webdav':
      need(['WEBDAV_URL', 'WEBDAV_USERNAME', 'WEBDAV_PASSWORD'])
      return {
        driver,
        url: text(env.WEBDAV_URL)!,
        username: text(env.WEBDAV_USERNAME)!,
        password: text(env.WEBDAV_PASSWORD)!,
        prefix: text(env.WEBDAV_PREFIX),
        allowPrivateNetwork,
      }
    default:
      throw new StorageEnvError(`STORAGE_DRIVER must be local, s3 or webdav (got "${driver}")`)
  }
}
