import { createDb } from '@repo/db'
import type { EmailJob } from '@repo/queue'
import { Redis } from 'ioredis'
import request from 'supertest'
import { createApp } from '../src/app'
import { createAuditLogger } from '../src/audit'
import { createAuth } from '../src/auth/auth'
import { APP_URL, TEST_DATABASE_URL, TEST_REDIS_URL } from './env'

/** Full API (real Postgres and Redis) with emails captured instead of queued. */
export function createTestApp() {
  const { db, client } = createDb(TEST_DATABASE_URL)
  const redis = new Redis(TEST_REDIS_URL)
  const emails: EmailJob[] = []
  const audit = createAuditLogger(db)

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
  })
  const app = createApp({ checks: {}, auth: { auth, db, audit } })

  return {
    app,
    auth,
    db,
    emails,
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
      await client`truncate table "audit_log", "two_factor", "invitation", "member", "organization", "session", "account", "user" cascade`
      await redis.flushdb()
    },
    async close() {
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
