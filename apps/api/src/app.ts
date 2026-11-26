import { existsSync } from 'node:fs'
import { join } from 'node:path'
import express, { Router } from 'express'

export type HealthCheck = () => Promise<void>

export interface AppDeps {
  checks: Record<string, HealthCheck>
  /** Built web app (apps/web/dist) served on the same origin in production. */
  webDir?: string
}

export function createApp({ checks, webDir }: AppDeps) {
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json())

  const api = Router()

  api.get('/health', async (_req, res) => {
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

  api.use((_req, res) => {
    res.status(404).json({ error: 'not_found' })
  })

  app.use('/api', api)

  if (webDir && existsSync(join(webDir, 'index.html'))) {
    app.use(express.static(webDir, { index: false, maxAge: '1y', immutable: true }))
    // Single-page app: every other GET returns index.html, never cached.
    app.get('/{*path}', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache')
      res.sendFile(join(webDir, 'index.html'))
    })
  }

  return app
}
