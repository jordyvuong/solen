import type { Scanner } from '@repo/storage'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Database, StorageResolver } from '@repo/db'
import type { EmailJob, SlackJob } from '@repo/queue'
import { toNodeHandler } from 'better-auth/node'
import express, { Router } from 'express'
import type { AuditLogger } from './audit'
import type { Auth } from './auth/auth'
import type { SsoConfig } from './auth/providers'
import { errorHandler, notFound } from './http/errors'
import { securityHeaders } from './http/security-headers'
import { requireSession, sameOrigin } from './http/session'
import { backupsRouter, type BackupSettings } from './routes/backups'
import { invitationsRouter } from './routes/invitations'
import { meRouter } from './routes/me'
import { membersRouter } from './routes/members'
import { organizationRouter } from './routes/organization'
import { projectSlackRouter, slackRouter, type SlackDeps } from './routes/slack'
import { storageRouter } from './routes/storage'
import { projectsRouter, type Publish } from './routes/projects'
import type { LiveReader } from './http/spec-versions'
import { setupRouter } from './routes/setup'
import { linksRouter } from './routes/links'
import { trashRouter } from './routes/trash'
import { updatesRouter } from './routes/updates'
import type { Releases } from './releases'
import { usersRouter } from './routes/users'

export type HealthCheck = () => Promise<void>

export interface AppDeps {
  checks: Record<string, HealthCheck>
  /** Authentication and its database; omitted in tests that only cover infrastructure routes. */
  auth?: {
    auth: Auth
    db: Database
    audit: AuditLogger
    sso?: SsoConfig
    /** Realtime push to an organization's open tabs (realtime.ts). */
    publish?: Publish
    /** Business emails (gates), through the worker's queue. */
    enqueueEmail?: (job: EmailJob) => Promise<void>
    /** The steps of a project, announced in Slack by the worker. */
    enqueueSlack?: (job: SlackJob) => Promise<void>
    /** Public URL of the app, for the links in those emails. */
    appUrl?: string
    /** The documents open in the live editor (document-sync.ts): their text ahead of the save. */
    liveDocument?: LiveReader
    /** Where each organization's files live (@repo/storage), and the largest one accepted, in bytes. */
    storages?: StorageResolver
    /** Hands an organization's storage change to the worker, which copies the files. */
    enqueueStorageMigration?: (job: { organizationId: string; startedBy: string }) => Promise<void>
    scanner?: Scanner
    fileMaxBytes?: number
    /** The Slack connector (ADR 0010); without it, its routes are not mounted. */
    slack?: SlackDeps
    /** The running version and the published ones (ADR 0011). */
    releases?: Releases
    /** The scheduled backup, as the host set it up (ADR 0012). */
    backups?: BackupSettings
    /** Tests only: lets the link check reach a local server. */
    linkAddressAllowed?: (address: string) => boolean
  }
  /** Built web app (apps/web/dist) served on the same origin in production. */
  webDir?: string
}

const CLOSED_AUTH_PATHS = [
  '/api/auth/organization/remove-member',
  '/api/auth/organization/update-member-role',
  '/api/auth/organization/leave',
]

export function createApp({ checks, auth, webDir }: AppDeps) {
  const app = express()
  app.disable('x-powered-by')
  // First of all, so that Better Auth, the API and the web app answer with them.
  app.use(securityHeaders(auth?.appUrl))
  // Behind Caddy in production: trust the proxy for the client IP (rate limits, sessions).
  app.set('trust proxy', 'loopback, linklocal, uniquelocal')

  if (auth) {
    // Members change role or leave through /api/members only, which keeps an admin
    // and a manager on every project: Better Auth's own endpoints are closed.
    app.all(CLOSED_AUTH_PATHS, (_req, res) => {
      res.status(404).json({ error: 'not_found' })
    })
    // Better Auth reads the raw body: mount it before express.json().
    app.all('/api/auth/*splat', toNodeHandler(auth.auth))
  }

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

  // A change asked from another site is refused, whatever cookies come with it
  // (defense in depth on top of SameSite cookies). Reading stays open to the checks below.
  if (auth?.appUrl) api.use(sameOrigin(auth.appUrl))

  if (auth) {
    // Public routes: the only ones reachable without a session. Keep this list short.
    api.use('/setup', setupRouter(auth))
    api.use('/invitations', invitationsRouter(auth))

    // Deny by default: everything mounted below requires a session, including
    // unknown paths (401, so they do not reveal which routes exist).
    api.use(requireSession(auth, { pendingTwoFactorPaths: ['/me'] }))
    api.use('/me', meRouter(auth))
    api.use('/organization/storage', storageRouter(auth))
    if (auth.slack) {
      const deps = { db: auth.db, audit: auth.audit, slack: auth.slack }
      api.use('/organization/slack', slackRouter(deps))
      api.use('/projects', projectSlackRouter(deps))
    }
    api.use('/organization', organizationRouter(auth))
    api.use('/members', membersRouter(auth))
    api.use('/trash', trashRouter(auth))
    if (auth.releases) {
      api.use('/updates', updatesRouter({ db: auth.db, releases: auth.releases }))
    }
    if (auth.backups) {
      const deps = { db: auth.db, settings: auth.backups, storages: auth.storages }
      api.use('/backups', backupsRouter(deps))
    }
    api.use('/links', linksRouter({ isAllowed: auth.linkAddressAllowed }))
    api.use('/projects', projectsRouter(auth))
    api.use('/users', usersRouter(auth))
  }

  api.use(notFound)
  api.use(errorHandler)
  app.use('/api', api)

  if (webDir && existsSync(join(webDir, 'index.html'))) {
    app.use(express.static(webDir, { index: false, maxAge: '1y', immutable: true }))
    // Single-page app: every other GET returns index.html, never cached by the
    // browser. Read once: the build does not change while the server runs.
    const indexHtml = readFileSync(join(webDir, 'index.html'))
    app.get('/{*path}', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache')
      res.type('html').send(indexHtml)
    })
  }

  return app
}
