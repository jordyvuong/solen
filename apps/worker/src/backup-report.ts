/**
 * Run by deploy/backup-offsite.sh, once per backup (ADR 0012):
 *   backup-report success <started> <bytes>
 *   backup-report failure <started>          what the script said on standard input
 * It records the run, and e-mails the administrators about a failed one.
 */
import { text } from 'node:stream/consumers'
import { createDb, recordBackupRun } from '@repo/db'
import { QUEUES, redisConnection, type EmailJob } from '@repo/queue'
import { Queue } from 'bullmq'
import { z } from 'zod'
import { alertAdministrators } from './backups'
import { loadEnv } from './env'

const args = z
  .tuple([z.enum(['success', 'failure']), z.coerce.date()])
  .rest(z.coerce.number().int().nonnegative())
  .parse(process.argv.slice(2))
const [outcome, startedAt, sizeBytes] = args

const env = loadEnv()
const { db, client } = createDb(env.DATABASE_URL)

if (outcome === 'success') {
  await recordBackupRun(db, { startedAt, succeeded: true, sizeBytes })
} else {
  const error = await text(process.stdin)
  await recordBackupRun(db, { startedAt, succeeded: false, error })
  const queue = new Queue<EmailJob>(QUEUES.email, {
    connection: redisConnection(env.REDIS_URL),
  })
  await alertAdministrators(db, queue, env.APP_URL, { problem: 'failed', error: error.trim() })
  await queue.close()
}

await client.end()
