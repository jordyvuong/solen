import { z } from 'zod'

try {
  process.loadEnvFile(new URL('../../../.env', import.meta.url))
} catch {
  // No .env file: rely on the environment (Docker, CI).
}

const envSchema = z.object({
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  API_PORT: z.coerce.number().int().positive().default(3000),
  /** Public URL of the app, e.g. https://projets.example.com (http://localhost:5173 in dev). */
  APP_URL: z.url(),
  /** Signs sessions and tokens. Generate with: openssl rand -base64 32 */
  BETTER_AUTH_SECRET: z.string().min(32),
  WEB_DIR: z.string().optional(),
  /** Brute-force protection on /api/auth. Only end-to-end tests turn it off. */
  AUTH_RATE_LIMIT: z.stringbool().default(true),
})

export type Env = z.infer<typeof envSchema>

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source)
  if (!result.success) {
    console.error('Invalid environment variables:\n' + z.prettifyError(result.error))
    process.exit(1)
  }
  return result.data
}
