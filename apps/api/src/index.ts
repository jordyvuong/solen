import { createServer } from 'node:http'
import { createDb, createStorageResolver } from '@repo/db'
import { createClamavScanner, noScanner } from '@repo/storage'
import { Redis } from 'ioredis'
import { createApp } from './app'
import { createAuditLogger } from './audit'
import { createAuth } from './auth/auth'
import { ssoFromEnv } from './auth/providers'
import { loadEnv } from './env'
import { createStorageMigrationQueue } from './jobs'
import { createEmailQueue } from './mail'
import { createDocumentSync } from './document-sync'
import { createRealtime } from './realtime'
import { loadReleases } from './releases'
import { createSlackCapture } from './slack/capture'
import { createSlackConnections } from './slack/connections'
import { createSlackGateway } from './slack/gateway'
import { createSlackQueue } from './slack/queue'

const env = loadEnv()
const { db, client: sql } = createDb(env.DATABASE_URL)
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1 })
const emails = createEmailQueue(env.REDIS_URL)
const storageJobs = createStorageMigrationQueue(env.REDIS_URL)
const slackJobs = createSlackQueue(env.REDIS_URL)
const audit = createAuditLogger(db)
const sso = ssoFromEnv(env)
if (env.FILE_SCAN === 'off') {
  console.warn('FILE_SCAN=off: uploaded files are NOT checked by an antivirus (tests only).')
}
const scanner = env.FILE_SCAN === 'off' ? noScanner : createClamavScanner(env.CLAMAV_URL)

const auth = createAuth({
  db,
  redis,
  appUrl: env.APP_URL,
  secret: env.BETTER_AUTH_SECRET,
  enqueueEmail: emails.enqueueEmail,
  audit,
  sso,
  rateLimit: env.AUTH_RATE_LIMIT,
})

const slackGateway = createSlackGateway()
const slack = createSlackConnections({
  db,
  gateway: slackGateway,
  serverSecret: env.BETTER_AUTH_SECRET,
  handle: createSlackCapture({
    db,
    gateway: slackGateway,
    serverSecret: env.BETTER_AUTH_SECRET,
    publish: (organizationId, message) => realtime.publish(organizationId, message),
    appUrl: env.APP_URL,
  }),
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
  auth: {
    auth,
    db,
    audit,
    sso,
    // The realtime server needs the HTTP server, created after the app: bound below.
    publish: (organizationId, message) => {
      realtime.publish(organizationId, message)
      // Rights may have changed: the live documents re-check theirs at once.
      void documents.onPublished(organizationId, message)
    },
    enqueueEmail: emails.enqueueEmail,
    appUrl: env.APP_URL,
    liveDocument: (documentId) => documents.read(documentId),
    storages: createStorageResolver(db, env.STORAGE_HOST),
    enqueueStorageMigration: storageJobs.enqueueStorageMigration,
    enqueueSlack: slackJobs.enqueueSlack,
    slack: {
      gateway: slackGateway,
      serverSecret: env.BETTER_AUTH_SECRET,
      refresh: slack.refresh,
    },
    scanner,
    fileMaxBytes: env.FILE_MAX_MB * 1024 * 1024,
    releases: loadReleases({ enabled: env.UPDATE_CHECK }),
    backups: {
      repository: env.BACKUP_REPOSITORY,
      keep: {
        daily: env.BACKUP_KEEP_DAILY,
        weekly: env.BACKUP_KEEP_WEEKLY,
        monthly: env.BACKUP_KEEP_MONTHLY,
      },
    },
  },
  webDir: env.WEB_DIR,
})

const server = createServer(app)

const realtime = createRealtime({ server, auth, db, appUrl: env.APP_URL })
const documents = createDocumentSync({
  auth,
  db,
  appUrl: env.APP_URL,
  publish: realtime.publish,
})
documents.attach(server)
void slack.start()

server.listen(env.API_PORT, () => {
  console.log(`API listening on http://localhost:${env.API_PORT}`)
})

async function shutdown() {
  await slack.close()
  await documents.close()
  await realtime.close()
  server.close()
  await Promise.allSettled([
    sql.end(),
    redis.quit(),
    emails.queue.close(),
    storageJobs.queue.close(),
    slackJobs.queue.close(),
  ])
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
