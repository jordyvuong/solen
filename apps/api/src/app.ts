import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Database } from '@repo/db'
import { toNodeHandler } from 'better-auth/node'
import express, { Router } from 'express'
import type { Auth } from './auth/auth'
import { errorHandler, notFound } from './http/errors'
import { invitationsRouter } from './routes/invitations'
import { meRouter } from './routes/me'
import { setupRouter } from './routes/setup'

export type HealthCheck = () => Promise<void>

export interface AppDeps {
  checks: Record<string, HealthCheck>
  /** Authentication and its database; omitted in tests that only cover infrastructure routes. */
  auth?: { auth: Auth; db: Database }
  /** Built web app (apps/web/dist) served on the same origin in production. */
  webDir?: string
}

export function createApp({ checks, auth, webDir }: AppDeps) {
  const app = express()
  app.disable('x-powered-by')
  // Behind Caddy in production: trust the proxy for the client IP (rate limits, sessions).
  app.set('trust proxy', 'loopback, linklocal, uniquelocal')

  // Better Auth reads the raw body: mount it before express.json().
  if (auth) app.all('/api/auth/*splat', toNodeHandler(auth.auth))

  app.use(express.json({ limit: '1mb' }))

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

  if (auth) {
    api.use('/setup', setupRouter(auth))
    api.use('/invitations', invitationsRouter(auth))
    api.use('/me', meRouter(auth))
  }

  api.use(notFound)
  api.use(errorHandler)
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
