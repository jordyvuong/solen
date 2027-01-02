import { fileURLToPath } from 'node:url'
import { storageHostFromEnv } from '@repo/db'
import { StorageEnvError } from '@repo/storage'
import { z } from 'zod'

try {
  process.loadEnvFile(new URL('../../../.env', import.meta.url))
} catch {
  // No .env file: rely on the environment (Docker, CI).
}

const envSchema = z.object({
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  /** SMTP relay, e.g. smtp://user:pass@smtp.example.com:587 (Mailpit in dev). */
  SMTP_URL: z.url(),
  MAIL_FROM: z.string().min(3),
  /** Public URL of the app, for the links in the Slack announcements. */
  APP_URL: z.url(),
  /** Set when the scheduled backup is (ADR 0012): its silence is then watched. */
  BACKUP_REPOSITORY: z.string().optional(),
  /** Decrypts the storage secrets kept in the database: the same value as the API's. */
  BETTER_AUTH_SECRET: z.string().min(32),
  /** Project files (local storage driver), as for the API. Default: storage/ at the repository root. */
  STORAGE_DIR: z
    .string()
    .optional()
    .transform((value) => value || fileURLToPath(new URL('../../../storage', import.meta.url))),
})

export function loadEnv(source: NodeJS.ProcessEnv = process.env) {
  const result = envSchema.safeParse(source)
  if (!result.success) {
    console.error('Invalid environment variables:\n' + z.prettifyError(result.error))
    process.exit(1)
  }
  try {
    const STORAGE_HOST = storageHostFromEnv(source, {
      defaultRoot: result.data.STORAGE_DIR,
      serverSecret: result.data.BETTER_AUTH_SECRET,
    })
    return { ...result.data, STORAGE_HOST }
  } catch (error) {
    if (!(error instanceof StorageEnvError)) throw error
    console.error('Invalid environment variables:\n' + error.message)
    process.exit(1)
  }
}
