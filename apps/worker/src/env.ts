import { fileURLToPath } from 'node:url'
import { storageConfigFromEnv, StorageEnvError } from '@repo/storage'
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
    const { STORAGE_DIR } = result.data
    const STORAGE = storageConfigFromEnv(source, STORAGE_DIR) ?? {
      driver: 'local' as const,
      root: STORAGE_DIR,
    }
    return { ...result.data, STORAGE }
  } catch (error) {
    if (!(error instanceof StorageEnvError)) throw error
    console.error('Invalid environment variables:\n' + error.message)
    process.exit(1)
  }
}
