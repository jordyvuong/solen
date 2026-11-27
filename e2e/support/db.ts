import { createDb } from '@repo/db'
import { Redis } from 'ioredis'
import { E2E_DATABASE_URL, E2E_REDIS_URL } from './env'

/** Back to a fresh install: no account, no session, no rate-limit counter. */
export async function resetInstance() {
  const { client } = createDb(E2E_DATABASE_URL)
  const redis = new Redis(E2E_REDIS_URL)
  try {
    await client`truncate table "audit_log", "two_factor", "invitation", "member", "organization", "session", "account", "user" cascade`
    await redis.flushdb()
  } finally {
    await Promise.all([client.end(), redis.quit()])
  }
}
