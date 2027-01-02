import { fileURLToPath } from 'node:url'
import { DEFAULT_FILE_MAX_MB } from '@repo/core'
import { storageHostFromEnv, type StorageHost } from '@repo/db'
import { StorageEnvError } from '@repo/storage'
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

/** How many backups are kept (deploy/.env), for the Sauvegardes page. */
const kept = (count: number) =>
  z.preprocess((value) => value || undefined, z.coerce.number().int().min(0).default(count))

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

  /** Asks GitHub once a day whether a newer version is out (ADR 0011). */
  UPDATE_CHECK: optional.pipe(z.stringbool().default(true)),

  /** The scheduled backup (ADR 0012): set up on the host, only shown here. */
  BACKUP_REPOSITORY: optional,
  BACKUP_KEEP_DAILY: kept(7),
  BACKUP_KEEP_WEEKLY: kept(4),
  BACKUP_KEEP_MONTHLY: kept(6),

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
  /** The host's storage choices: STORAGE_DRIVER imposes one on every organization. */
  STORAGE_HOST: StorageHost
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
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
