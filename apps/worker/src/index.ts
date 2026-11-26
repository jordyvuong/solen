import { Worker } from 'bullmq'
import { loadEnv } from './env'

const env = loadEnv()
const { hostname, port, password } = new URL(env.REDIS_URL)
const connection = {
  host: hostname,
  port: Number(port || 6379),
  password: password || undefined,
  maxRetriesPerRequest: null,
}

// System queue: maintenance jobs. Notifications, syncs and backups will get their own queues.
const systemWorker = new Worker(
  'system',
  async (job) => {
    if (job.name === 'ping') return { pong: Date.now() }
    throw new Error(`Unknown job: ${job.name}`)
  },
  { connection },
)

systemWorker.on('ready', () => console.log('Worker ready (queue: system)'))
systemWorker.on('failed', (job, err) => console.error(`Job ${job?.id} failed:`, err.message))

async function shutdown() {
  await systemWorker.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
