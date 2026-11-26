// End-to-end settings. Defaults match docker-compose.yml; CI overrides them.
try {
  process.loadEnvFile(new URL('../../.env', import.meta.url))
} catch {
  // No .env file (CI).
}

export const PORT = 4173
export const APP_URL = `http://localhost:${PORT}`
export const E2E_DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? 'postgres://ariane:ariane@localhost:5433/ariane_e2e'
/** A Redis database of its own: the dev worker must not pick up the test emails. */
export const E2E_REDIS_URL = process.env.E2E_REDIS_URL ?? 'redis://localhost:6380/2'
export const SMTP_URL = process.env.SMTP_URL ?? 'smtp://localhost:1025'
export const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://localhost:8025'
