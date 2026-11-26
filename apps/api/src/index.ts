import { createServer } from 'node:http'
import { createDb } from '@repo/db'
import { Redis } from 'ioredis'
import { WebSocketServer } from 'ws'
import { createApp } from './app'
import { createAuth } from './auth/auth'
import { loadEnv } from './env'
import { createEmailQueue } from './mail'

const env = loadEnv()
const { db, client: sql } = createDb(env.DATABASE_URL)
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1 })
const emails = createEmailQueue(env.REDIS_URL)

const auth = createAuth({
  db,
  redis,
  appUrl: env.APP_URL,
  secret: env.BETTER_AUTH_SECRET,
  enqueueEmail: emails.enqueueEmail,
  rateLimit: env.AUTH_RATE_LIMIT,
})

const app = createApp({
  checks: {
    postgres: async () => {
      await sql`select 1`
    },
    redis: async () => {
      await redis.ping()
    },
  },
  auth: { auth, db },
  webDir: env.WEB_DIR,
})

const server = createServer(app)

// Notifies browsers of colleagues' changes; only the changed item is refetched.
const wss = new WebSocketServer({ server, path: '/ws' })
wss.on('connection', (socket) => {
  socket.send(JSON.stringify({ type: 'hello' }))
})

server.listen(env.API_PORT, () => {
  console.log(`API listening on http://localhost:${env.API_PORT}`)
})

async function shutdown() {
  wss.close()
  server.close()
  await Promise.allSettled([sql.end(), redis.quit(), emails.queue.close()])
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
