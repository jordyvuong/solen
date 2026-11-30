import { describe, expect, it } from 'vitest'
import { storageConfigFromEnv, StorageEnvError } from './env'

describe('storageConfigFromEnv', () => {
  it('chooses nothing when STORAGE_DRIVER is empty', () => {
    expect(storageConfigFromEnv({}, '/data')).toBeNull()
    expect(storageConfigFromEnv({ STORAGE_DRIVER: '  ' }, '/data')).toBeNull()
  })

  it('reads the disk, S3 and WebDAV settings', () => {
    expect(storageConfigFromEnv({ STORAGE_DRIVER: 'local' }, '/data')).toEqual({
      driver: 'local',
      root: '/data',
    })
    expect(
      storageConfigFromEnv(
        {
          STORAGE_DRIVER: 's3',
          S3_ENDPOINT: 'https://s3.example.com',
          S3_BUCKET: 'ariane',
          S3_ACCESS_KEY_ID: 'id',
          S3_SECRET_ACCESS_KEY: 'secret',
          STORAGE_PRIVATE_NETWORK: 'deny',
        },
        '/data',
      ),
    ).toMatchObject({
      driver: 's3',
      region: 'us-east-1',
      forcePathStyle: true,
      allowPrivateNetwork: false,
    })
    expect(
      storageConfigFromEnv(
        {
          STORAGE_DRIVER: 'webdav',
          WEBDAV_URL: 'https://cloud.example.com/dav',
          WEBDAV_USERNAME: 'ariane',
          WEBDAV_PASSWORD: 'pw',
        },
        '/data',
      ),
    ).toMatchObject({ driver: 'webdav', allowPrivateNetwork: true })
  })

  it('names what is missing, and refuses an unknown driver', () => {
    expect(() => storageConfigFromEnv({ STORAGE_DRIVER: 's3', S3_BUCKET: 'x' }, '/d')).toThrow(
      /S3_ENDPOINT, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY/,
    )
    expect(() => storageConfigFromEnv({ STORAGE_DRIVER: 'ftp' }, '/d')).toThrow(StorageEnvError)
  })
})
