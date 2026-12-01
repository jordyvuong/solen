import {
  QUEUES,
  redisConnection,
  STORAGE_MIGRATION_JOB_OPTIONS,
  storageMigrationJobSchema,
  type StorageMigrationJob,
} from '@repo/queue'
import { Queue } from 'bullmq'

/** Producer side of the storage migration queue: the worker copies the files. */
export function createStorageMigrationQueue(redisUrl: string) {
  const queue = new Queue<StorageMigrationJob>(QUEUES.storageMigration, {
    connection: redisConnection(redisUrl),
  })
  return {
    queue,
    async enqueueStorageMigration(job: { organizationId: string; startedBy: string }) {
      const data = storageMigrationJobSchema.parse(job)
      await queue.add('migrate', data, STORAGE_MIGRATION_JOB_OPTIONS)
    },
  }
}
