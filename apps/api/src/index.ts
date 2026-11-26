import { createServer } from 'node:http'
import { createDb } from '@repo/db'
import { Redis } from 'ioredis'
import { WebSocketServer } from 'ws'
import { createApp } from './app'
import { loadEnv } from './env'

const env = loadEnv()
const { client: sql } = createDb(env.DATABASE_URL)
const redis = new Redis(env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 })

const app = createApp({
  checks: {
    postgres: async () => {
      await sql`select 1`
    },
    redis: async () => {
      await redis.ping()
    },
  },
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
  await Promise.allSettled([sql.end(), redis.quit()])
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
