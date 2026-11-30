import type { Storage } from './index'
import { createLocalStorage } from './local'
import { createS3Storage, type S3Config } from './s3'
import { createWebdavStorage, type WebdavConfig } from './webdav'

/** Which storage to use, and where. The API and the worker build theirs from the same value. */
export type StorageConfig =
  | { driver: 'local'; root: string }
  | ({ driver: 's3' } & S3Config)
  | ({ driver: 'webdav' } & WebdavConfig)

export function createStorageFromConfig(config: StorageConfig): Storage {
  switch (config.driver) {
    case 'local':
      return createLocalStorage(config.root)
    case 's3':
      return createS3Storage(config)
    case 'webdav':
      return createWebdavStorage(config)
  }
}
