/**
 * Entry point for the Better Auth CLI only (schema generation):
 *   pnpm --filter @repo/api auth:generate
 * It mirrors the real configuration with inert dependencies.
 */
import type { Database } from '@repo/db'
import type { Redis } from 'ioredis'
import { createAuth } from './auth'

export const auth = createAuth({
  db: {} as Database,
  redis: {} as Redis,
  appUrl: 'http://localhost:5173',
  secret: 'cli-only-secret-cli-only-secret-00',
  enqueueEmail: async () => {},
  audit: async () => {},
  sso: {},
})
