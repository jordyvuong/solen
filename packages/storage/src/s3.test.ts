import './test-env'
import { randomUUID } from 'node:crypto'
import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3'
import { describeStorage } from './contract'
import { createS3Storage } from './s3'

/**
 * Against a real S3-compatible server (`docker compose up -d` starts one on
 * 9100). Skipped when S3_TEST_ENDPOINT is not set.
 */
const endpoint = process.env.S3_TEST_ENDPOINT

const bucket = process.env.S3_TEST_BUCKET ?? 'ariane-test'
const credentials = {
  accessKeyId: process.env.S3_TEST_ACCESS_KEY ?? 'ariane',
  secretAccessKey: process.env.S3_TEST_SECRET_KEY ?? 'ariane-secret',
}

let bucketReady: Promise<unknown> | undefined
/** The bucket is created once, the first time a test needs it. */
function ensureBucket() {
  bucketReady ??= new S3Client({
    endpoint,
    region: 'us-east-1',
    forcePathStyle: true,
    credentials,
  })
    .send(new CreateBucketCommand({ Bucket: bucket }))
    .catch((error: { name?: string }) => {
      if (error.name !== 'BucketAlreadyOwnedByYou' && error.name !== 'BucketAlreadyExists')
        throw error
    })
  return bucketReady
}

describeStorage(
  's3',
  async () => {
    await ensureBucket()
    const storage = createS3Storage({
      endpoint: endpoint!,
      region: 'us-east-1',
      bucket,
      ...credentials,
      forcePathStyle: true,
      // A prefix per run: tests never see each other's objects.
      prefix: `tests/${randomUUID()}`,
    })
    return {
      storage,
      cleanup: async () => {
        for (const key of ['p', 'q', 'a']) await storage.remove(key)
      },
    }
  },
  { skip: !endpoint },
)
