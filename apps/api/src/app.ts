import express from 'express'

export type HealthCheck = () => Promise<void>

export interface AppDeps {
  checks: Record<string, HealthCheck>
}

export function createApp({ checks }: AppDeps) {
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json())

  app.get('/health', async (_req, res) => {
    const entries = await Promise.all(
      Object.entries(checks).map(async ([name, check]) => {
        try {
          await check()
          return [name, 'ok'] as const
        } catch {
          return [name, 'error'] as const
        }
      }),
    )
    const services = Object.fromEntries(entries)
    const healthy = entries.every(([, status]) => status === 'ok')
    res.status(healthy ? 200 : 503).json({ status: healthy ? 'ok' : 'degraded', services })
  })

  return app
}
