import { fileURLToPath } from 'node:url'
import { DEFAULT_FILE_MAX_MB } from '@repo/core'
import { storageConfigFromEnv, StorageEnvError, type StorageConfig } from '@repo/storage'
import { z } from 'zod'

try {
  process.loadEnvFile(new URL('../../../.env', import.meta.url))
} catch {
  // No .env file: rely on the environment (Docker, CI).
}

/** Empty strings count as unset, so `.env.example` can list every variable. */
const optional = z
  .string()
  .optional()
  .transform((value) => value || undefined)

const envSchema = z.object({
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  API_PORT: z.coerce.number().int().positive().default(3000),
  /** Public URL of the app, e.g. https://projets.example.com (http://localhost:5173 in dev). */
  APP_URL: z.url(),
  /** Signs sessions and tokens. Generate with: openssl rand -base64 32 */
  BETTER_AUTH_SECRET: z.string().min(32),
  WEB_DIR: z.string().optional(),
  /** Project files, on this disk (local storage driver). Default: storage/ at the repository root. */
  STORAGE_DIR: optional.transform(
    (value) => value ?? fileURLToPath(new URL('../../../storage', import.meta.url)),
  ),
  /**
   * The antivirus every upload goes through. "off" only for automated tests:
   * without it, files would join projects unchecked.
   */
  FILE_SCAN: z.enum(['clamav', 'off']).default('clamav'),
  /** clamd, e.g. tcp://clamav:3310 (the docker compose service). */
  CLAMAV_URL: z.url().default('tcp://localhost:3310'),
  /** Largest file accepted, in megabytes. */
  FILE_MAX_MB: z.coerce.number().int().positive().default(DEFAULT_FILE_MAX_MB),
  /** Brute-force protection on /api/auth. Only end-to-end tests turn it off. */
  AUTH_RATE_LIMIT: z.stringbool().default(true),

  // Sign-in providers: each one is offered only when its client id and secret are set.
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
  MICROSOFT_CLIENT_ID: optional,
  MICROSOFT_CLIENT_SECRET: optional,
  /** Entra ID tenant: a tenant id or domain, or `organizations` for any work account. */
  MICROSOFT_TENANT_ID: z.string().default('organizations'),
  /** Any OpenID Connect provider (Keycloak, Authentik, Okta…). */
  OIDC_CLIENT_ID: optional,
  OIDC_CLIENT_SECRET: optional,
  /** e.g. https://sso.example.com/realms/acme/.well-known/openid-configuration */
  OIDC_DISCOVERY_URL: optional.pipe(z.url().optional()),
  /** Button label on the sign-in screen. */
  OIDC_NAME: z.string().default("SSO de l'entreprise"),
})

export type Env = z.infer<typeof envSchema> & {
  /** Where the files go: what the host set in STORAGE_DRIVER, else the disk (STORAGE_DIR). */
  STORAGE: StorageConfig
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source)
  if (!result.success) {
    console.error('Invalid environment variables:\n' + z.prettifyError(result.error))
    process.exit(1)
  }
  try {
    const { STORAGE_DIR } = result.data
    const STORAGE = storageConfigFromEnv(source, STORAGE_DIR) ?? {
      driver: 'local',
      root: STORAGE_DIR,
    }
    return { ...result.data, STORAGE }
  } catch (error) {
    if (!(error instanceof StorageEnvError)) throw error
    console.error('Invalid environment variables:\n' + error.message)
    process.exit(1)
  }
}
