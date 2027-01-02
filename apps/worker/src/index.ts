import {
  announceSlack,
  createDb,
  createStorageResolver,
  migrateOrganizationStorage,
  purgeTrashedFiles,
  purgeTrashedMeetings,
  purgeTrashedProjects,
  purgeTrashedTasks,
} from '@repo/db'
import {
  QUEUES,
  redisConnection,
  slackJobSchema,
  storageMigrationJobSchema,
  type EmailJob,
} from '@repo/queue'
import { Queue, Worker } from 'bullmq'
import { checkBackups } from './backups'
import { createEmailProcessor } from './email/transport'
import { loadEnv } from './env'
import { createSlackPoster } from './slack'

const env = loadEnv()
const connection = redisConnection(env.REDIS_URL)
const { db, client: sql } = createDb(env.DATABASE_URL)
const storages = createStorageResolver(db, env.STORAGE_HOST)
const announcer = {
  serverSecret: env.BETTER_AUTH_SECRET,
  appUrl: env.APP_URL,
  poster: createSlackPoster(),
}

const emails = new Queue<EmailJob>(QUEUES.email, { connection })

const workers = [
  // Maintenance jobs.
  new Worker(
    QUEUES.system,
    async (job) => {
      if (job.name === 'ping') return { pong: Date.now() }
      if (job.name === 'purge-trash') {
        return {
          purged: await purgeTrashedProjects(db, { storages }),
          files: await purgeTrashedFiles(db, { storages }),
          tasks: await purgeTrashedTasks(db),
          meetings: await purgeTrashedMeetings(db),
        }
      }
      if (job.name === 'check-backups') {
        return checkBackups(db, emails, {
          configured: Boolean(env.BACKUP_REPOSITORY),
          appUrl: env.APP_URL,
        })
      }
      throw new Error(`Unknown job: ${job.name}`)
    },
    { connection },
  ),
  // One migration at a time: each one reads and writes every file of an organization.
  new Worker(
    QUEUES.storageMigration,
    async (job) => {
      const { organizationId, startedBy } = storageMigrationJobSchema.parse(job.data)
      return migrateOrganizationStorage(db, storages, organizationId, { startedBy })
    },
    { connection, concurrency: 1 },
  ),
  // One at a time: two updates of a request must not post it twice.
  new Worker(
    QUEUES.slack,
    async (job) => announceSlack(db, slackJobSchema.parse(job.data), announcer),
    { connection, concurrency: 1 },
  ),
  new Worker(QUEUES.email, createEmailProcessor({ smtpUrl: env.SMTP_URL, from: env.MAIL_FROM }), {
    connection,
    concurrency: 5,
  }),
]

for (const worker of workers) {
  worker.on('ready', () => console.log(`Worker ready (queue: ${worker.name})`))
  worker.on('failed', (job, err) =>
    console.error(
      `[${worker.name}] job ${job?.id} failed (attempt ${job?.attemptsMade}):`,
      err.message,
    ),
  )
}

// After the listeners above, so no 'ready' event is missed.
// Every night at 3:00: projects, files, folders and tasks left in the trash past their retention period.
// Idempotent: restarting the worker updates the schedule instead of adding one.
const system = new Queue(QUEUES.system, { connection })
await system.upsertJobScheduler(
  'purge-trash',
  { pattern: '0 3 * * *' },
  { name: 'purge-trash', opts: { removeOnComplete: 30, removeOnFail: 100 } },
)

// Every morning: after the night's backup.
await system.upsertJobScheduler(
  'check-backups',
  { pattern: '0 8 * * *' },
  { name: 'check-backups', opts: { removeOnComplete: 30, removeOnFail: 100 } },
)

async function shutdown() {
  await Promise.all([...workers.map((w) => w.close()), system.close(), emails.close()])
  await sql.end()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
