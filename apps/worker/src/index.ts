import { QUEUES, redisConnection } from '@repo/queue'
import { Worker } from 'bullmq'
import { createEmailProcessor } from './email/transport'
import { loadEnv } from './env'

const env = loadEnv()
const connection = redisConnection(env.REDIS_URL)

const workers = [
  // Maintenance jobs.
  new Worker(
    QUEUES.system,
    async (job) => {
      if (job.name === 'ping') return { pong: Date.now() }
      throw new Error(`Unknown job: ${job.name}`)
    },
    { connection },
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

async function shutdown() {
  await Promise.all(workers.map((w) => w.close()))
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
