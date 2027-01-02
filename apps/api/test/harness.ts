import type { SlackMessage } from '@repo/core'
import type { LiveReader } from '../src/http/spec-versions'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createDb,
  createStorageResolver,
  announceSlack,
  migrateOrganizationStorage,
  type SlackAnnouncement,
  type SlackPoster,
  schema,
} from '@repo/db'
import { createLocalStorage, ScannerUnavailableError, type Scanner } from '@repo/storage'
import { text } from 'node:stream/consumers'
import type { EmailJob } from '@repo/queue'
import { eq } from 'drizzle-orm'
import { Redis } from 'ioredis'
import request from 'supertest'
import { createApp } from '../src/app'
import { createAuditLogger } from '../src/audit'
import type { Releases } from '../src/releases'
import type { BackupSettings } from '../src/routes/backups'
import { createSlackCapture } from '../src/slack/capture'
import type { SlackGateway, SlackInteraction, SlackView } from '../src/slack/gateway'
import { createAuth } from '../src/auth/auth'
import { APP_URL, TEST_DATABASE_URL, TEST_REDIS_URL } from './env'

/** Stands in for scrypt, which costs tens of milliseconds a password by design. */
const sha256 = (password: string) => createHash('sha256').update(password).digest('hex')
const fastPasswordHasher = {
  hash: async (password: string) => sha256(password),
  verify: async ({ hash, password }: { hash: string; password: string }) =>
    hash === sha256(password),
}

/** Full API (real Postgres and Redis) with emails captured instead of queued. */
/** `webDir`: a compiled interface to serve, for the tests of what the API serves besides /api. */
export function createTestApp({
  webDir,
  releases,
  backups,
}: { webDir?: string; releases?: Releases; backups?: BackupSettings } = {}) {
  const { db, client } = createDb(TEST_DATABASE_URL)
  const redis = new Redis(TEST_REDIS_URL)
  const emails: EmailJob[] = []
  const audit = createAuditLogger(db)
  /** Project files of this test file, in a folder of its own. */
  const storageDir = mkdtempSync(join(tmpdir(), 'solen-files-'))
  const storage = createLocalStorage(storageDir)
  const storageHost = {
    imposed: null,
    defaultRoot: storageDir,
    allowPrivateNetwork: true,
    serverSecret: 'test-secret-test-secret-test-secret-00',
  }
  const storages = createStorageResolver(db, storageHost)
  /** Storage migrations the API handed to the worker, run by `runStorageMigrations`. */
  const storageJobs: { organizationId: string; startedBy: string }[] = []
  /** ClamAV stand-in: flags the EICAR test file, or is down when a test says so. */
  const antivirus = { down: false }
  /** The mail queue, down when a test says so. */
  const mailQueue = { down: false }
  const scanner: Scanner = {
    async scan(content) {
      const body = await text(content)
      if (antivirus.down) throw new ScannerUnavailableError(new Error('down'))
      return body.includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE')
        ? { clean: false, signature: 'Eicar-Test-Signature' }
        : { clean: true }
    },
  }

  /** Slack stand-in: two channels, the people a test declares, what Solen sent. */
  const slack = {
    /** Slack user id → address and name. */
    people: new Map<string, { email: string; name: string; timeZone?: string }>(),
    opened: [] as SlackView[],
    updated: [] as SlackView[],
    replies: [] as { channelId: string; threadTs: string; text: string }[],
    ephemerals: [] as string[],
    /** The announcements in channels, and their updates. */
    posts: [] as { channelId: string; ts: string; message: SlackMessage }[],
    edits: [] as { channelId: string; ts: string; message: SlackMessage }[],
    /** The code Slack refuses announcements with, when a test says so. */
    postError: null as string | null,
    /** Announcements the API handed to the worker, run by `runSlackAnnouncements`. */
    jobs: [] as SlackAnnouncement[],
    /** Organizations whose connection was opened, closed or reopened. */
    refreshed: [] as string[],
    replyFails: false,
  }
  const slackGateway: SlackGateway = {
    client: (botToken) => ({
      async authTest() {
        if (botToken === 'xoxb-wrong') throw new Error('invalid_auth')
        return { teamId: 'T1', teamName: 'Atelier Nord' }
      },
      async channels() {
        return [
          { id: 'C1', name: 'proj-vincennes', private: false },
          { id: 'C2', name: 'general', private: false },
        ]
      },
      async user(id) {
        const person = slack.people.get(id)
        return {
          email: person?.email ?? null,
          name: person?.name ?? '',
          timeZone: person?.timeZone ?? null,
        }
      },
      async openView(_triggerId, view) {
        slack.opened.push(view)
      },
      async updateView(_viewId, view) {
        slack.updated.push(view)
      },
      async reply(channelId, threadTs, text) {
        if (slack.replyFails) throw new Error('not_in_channel')
        slack.replies.push({ channelId, threadTs, text })
      },
    }),
    async checkAppToken(appToken) {
      if (appToken === 'xapp-wrong') throw new Error('invalid_auth')
    },
    listen: () => ({ close: async () => {} }),
    async ephemeral(_responseUrl, text) {
      slack.ephemerals.push(text)
    },
  }

  const refuse = () => {
    if (slack.postError) {
      throw Object.assign(new Error(slack.postError), { data: { error: slack.postError } })
    }
  }
  const slackPoster: SlackPoster = {
    async post(_token, channelId, message) {
      refuse()
      const ts = `${slack.posts.length + 1}.0`
      slack.posts.push({ channelId, ts, message })
      return ts
    },
    async update(_token, channelId, ts, message) {
      refuse()
      slack.edits.push({ channelId, ts, message })
    },
  }

  const auth = createAuth({
    db,
    redis,
    appUrl: APP_URL,
    secret: 'test-secret-test-secret-test-secret-00',
    enqueueEmail: async (job) => {
      emails.push(job)
    },
    audit,
    rateLimit: false,
    passwordHasher: fastPasswordHasher,
  })
  /** The live documents, when a test file runs them (documents.test.ts). */
  const live: { read?: LiveReader } = {}
  /** Realtime messages the API published, by organization. */
  const published: { organizationId: string; message: Record<string, unknown> }[] = []
  const app = createApp({
    webDir,
    checks: {},
    auth: {
      auth,
      db,
      audit,
      publish: (organizationId, message) => published.push({ organizationId, message }),
      enqueueEmail: async (job) => {
        if (mailQueue.down) throw new Error('queue down')
        emails.push(job)
      },
      appUrl: APP_URL,
      liveDocument: (documentId) => live.read?.(documentId),
      storages,
      slack: {
        gateway: slackGateway,
        serverSecret: storageHost.serverSecret,
        refresh: async (organizationId) => {
          slack.refreshed.push(organizationId)
        },
      },
      enqueueSlack: async (job) => {
        slack.jobs.push(job)
      },
      enqueueStorageMigration: async (job) => {
        storageJobs.push(job)
      },
      scanner,
      // Small, so the size limit is easy to test.
      fileMaxBytes: 1024 * 1024,
      releases,
      backups,
    },
  })

  const capture = createSlackCapture({
    db,
    gateway: slackGateway,
    serverSecret: storageHost.serverSecret,
    publish: (organizationId, message) => published.push({ organizationId, message }),
    appUrl: APP_URL,
  })
  /** A gesture made in Slack; returns what Solen answered it with. */
  async function slackGesture(organizationId: string, body: SlackInteraction['body']) {
    let answer: unknown
    await capture(organizationId, {
      body,
      ack: async (response) => {
        answer = response
      },
    })
    return answer
  }

  return {
    slack,
    slackGesture,
    app,
    live,
    auth,
    db,
    emails,
    published,
    storage,
    storages,
    storageHost,
    storageJobs,
    /** What the worker would do with the queued announcements. */
    async runSlackAnnouncements() {
      for (const job of slack.jobs.splice(0)) {
        await announceSlack(db, job, {
          serverSecret: storageHost.serverSecret,
          appUrl: APP_URL,
          poster: slackPoster,
        })
      }
    },
    /** What the worker would do with the queued migrations. */
    async runStorageMigrations() {
      const outcomes: string[] = []
      for (const job of storageJobs.splice(0)) {
        outcomes.push(
          await migrateOrganizationStorage(db, storages, job.organizationId, {
            startedBy: job.startedBy,
          }),
        )
      }
      return outcomes
    },
    storageDir,
    antivirus,
    mailQueue,
    /** Audit log entries, oldest first. */
    async auditLog() {
      return client<
        {
          action: string
          actor_email: string | null
          organization_id: string | null
          metadata: Record<string, unknown>
        }[]
      >`
        select action, actor_email, organization_id, metadata from audit_log order by created_at, id`
    },
    /** A cookie-keeping client, sending the Origin header Better Auth expects. */
    agent() {
      const agent = request.agent(app)
      agent.set('Origin', APP_URL)
      return agent
    },
    async reset() {
      emails.length = 0
      published.length = 0
      storageJobs.length = 0
      antivirus.down = false
      mailQueue.down = false
      slack.people.clear()
      for (const list of [
        slack.opened,
        slack.updated,
        slack.replies,
        slack.ephemerals,
        slack.refreshed,
        slack.posts,
        slack.edits,
        slack.jobs,
      ])
        list.length = 0
      slack.replyFails = false
      slack.postError = null
      await client`truncate table "audit_log", "two_factor", "invitation", "member", "organization", "session", "account", "user" cascade`
      await redis.flushdb()
      rmSync(join(storageDir, 'projets'), { recursive: true, force: true })
    },
    async close() {
      rmSync(storageDir, { recursive: true, force: true })
      await Promise.all([client.end(), redis.quit()])
    },
  }
}

export type TestApp = ReturnType<typeof createTestApp>

export const ADMIN = {
  organizationName: 'Atelier Dupont & Fils',
  name: 'Claire Dupont',
  email: 'claire@dupont.example',
  password: 'correct horse battery',
}

export async function setUp(t: TestApp) {
  await t.agent().post('/api/setup').send(ADMIN).expect(201)
}

export async function signIn(t: TestApp, email: string, password: string) {
  const agent = t.agent()
  await agent.post('/api/auth/sign-in/email').send({ email, password }).expect(200)
  return agent
}

/** Invites someone into the setup's organization with `role` and accepts for them; returns their user id. */
export async function addMember(
  t: TestApp,
  person: { name: string; email: string; password: string },
  role: 'admin' | 'executive' | 'member' = 'member',
) {
  const admin = await signIn(t, ADMIN.email, ADMIN.password)
  await admin
    .post('/api/auth/organization/invite-member')
    .send({ email: person.email, role })
    .expect(200)
  const mail = t.emails.findLast((e) => e.template === 'invitation')
  if (mail?.template !== 'invitation') throw new Error('no invitation email')
  const id = mail.data.url.split('/invitation/')[1]
  await t
    .agent()
    .post(`/api/invitations/${id}/accept`)
    .send({ name: person.name, password: person.password })
    .expect(201)
  const [user] = await t.db
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(eq(schema.user.email, person.email))
  if (!user) throw new Error(`no account for ${person.email}`)
  return user.id
}
