try {
  process.loadEnvFile(new URL('../../../.env', import.meta.url))
} catch {
  // CI provides the variables directly.
}

function required(name: string): string {
  const value = process.env[name]
  if (!value) {
    throw new Error(
      `${name} is missing. Start the services (docker compose up -d --wait) and copy .env.example to .env.`,
    )
  }
  return value
}

export const TEST_DATABASE_URL = required('TEST_DATABASE_URL')
export const TEST_REDIS_URL = required('TEST_REDIS_URL')
export const APP_URL = 'http://localhost:5173'
