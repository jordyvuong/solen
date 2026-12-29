import { canEditProject, canManageOrganization, slackManifest } from '@repo/core'
import { encryptSecret, schema, type Database } from '@repo/db'
import { and, asc, eq, isNull, ne } from 'drizzle-orm'
import { Router, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import type { AuditLogger } from '../audit'
import { createAudited } from '../http/audited'
import { HttpError, parseBody } from '../http/errors'
import { loadProject, scopeOf } from '../http/projects'
import { sessionOf } from '../http/session'
import { slackSecretContext } from '../slack/connections'
import { createSlackApi } from '../slack/stored'
import type { SlackGateway } from '../slack/gateway'

export interface SlackDeps {
  gateway: SlackGateway
  serverSecret: string
  /** Opens, reopens or closes the organization's connection after a change. */
  refresh: (organizationId: string) => Promise<void>
}

interface Deps {
  db: Database
  audit: AuditLogger
  slack: SlackDeps
}

const token = (prefix: string) => z.string().trim().startsWith(prefix).max(300)

/** The organization's Slack app: its admins connect and disconnect it (ADR 0010). */
export function slackRouter({ db, audit, slack }: Deps) {
  const router = Router()
  const audited = createAudited(db, audit)

  // Connecting calls Slack twice with what was pasted: a person does not try ten times a minute.
  const connectLimit = rateLimit({
    windowMs: 60_000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (_req, res) => sessionOf(res).user.id,
    message: { error: 'too_many_attempts' },
  })

  async function admin(res: Response) {
    const s = await scopeOf(db, sessionOf(res))
    if (!canManageOrganization(s.orgRole)) throw new HttpError(403, 'forbidden')
    return s
  }

  async function view(organizationId: string) {
    const [[connection], projects] = await Promise.all([
      db
        .select({
          teamName: schema.slackConnection.teamName,
          connectedAt: schema.slackConnection.connectedAt,
          connectedBy: schema.user.name,
          lastError: schema.slackConnection.lastError,
          lastErrorAt: schema.slackConnection.lastErrorAt,
        })
        .from(schema.slackConnection)
        .leftJoin(schema.user, eq(schema.user.id, schema.slackConnection.connectedBy))
        .where(eq(schema.slackConnection.organizationId, organizationId)),
      db
        .select({
          id: schema.project.id,
          name: schema.project.name,
          channelId: schema.slackChannel.channelId,
          channelName: schema.slackChannel.channelName,
        })
        .from(schema.project)
        .leftJoin(schema.slackChannel, eq(schema.slackChannel.projectId, schema.project.id))
        .where(
          and(
            eq(schema.project.organizationId, organizationId),
            isNull(schema.project.deletedAt),
            ne(schema.project.status, 'closed'),
          ),
        )
        .orderBy(asc(schema.project.name)),
    ])
    return { connection: connection ?? null, manifest: slackManifest(), projects }
  }

  router.get('/', async (_req, res) => {
    const s = await admin(res)
    res.json(await view(s.organizationId))
  })

  router.post('/', connectLimit, async (req, res) => {
    const body = parseBody(
      z.object({ botToken: token('xoxb-'), appToken: token('xapp-') }),
      req.body,
    )
    const s = await admin(res)
    // Both tokens are tried before anything is stored; Slack's own error is never echoed.
    const team = await slack.gateway
      .client(body.botToken)
      .authTest()
      .catch(() => {
        throw new HttpError(400, 'slack_bot_token')
      })
    await slack.gateway.checkAppToken(body.appToken).catch(() => {
      throw new HttpError(400, 'slack_app_token')
    })
    const values = {
      teamId: team.teamId,
      teamName: team.teamName,
      botToken: encryptSecret(
        body.botToken,
        slack.serverSecret,
        slackSecretContext(s.organizationId, 'bot'),
      ),
      appToken: encryptSecret(
        body.appToken,
        slack.serverSecret,
        slackSecretContext(s.organizationId, 'app'),
      ),
      connectedBy: s.userId,
      connectedAt: new Date(),
      lastError: null,
      lastErrorAt: null,
    }
    await audited(req, res, s, async (tx) => {
      await tx
        .insert(schema.slackConnection)
        .values({ organizationId: s.organizationId, ...values })
        .onConflictDoUpdate({ target: schema.slackConnection.organizationId, set: values })
      return {
        result: null,
        entry: {
          action: 'slack.connected',
          targetType: 'organization',
          targetId: s.organizationId,
          metadata: { team: team.teamName },
        },
      }
    })
    await slack.refresh(s.organizationId)
    res.status(201).json(await view(s.organizationId))
  })

  router.delete('/', async (req, res) => {
    const s = await admin(res)
    await audited(req, res, s, async (tx) => {
      await tx
        .delete(schema.slackConnection)
        .where(eq(schema.slackConnection.organizationId, s.organizationId))
      // The channels and the messages belong to that workspace.
      await tx
        .delete(schema.slackGateMessage)
        .where(eq(schema.slackGateMessage.organizationId, s.organizationId))
      await tx
        .delete(schema.slackMinutesMessage)
        .where(eq(schema.slackMinutesMessage.organizationId, s.organizationId))
      await tx
        .delete(schema.slackChannel)
        .where(eq(schema.slackChannel.organizationId, s.organizationId))
      return {
        result: null,
        entry: {
          action: 'slack.disconnected',
          targetType: 'organization',
          targetId: s.organizationId,
        },
      }
    })
    await slack.refresh(s.organizationId)
    res.status(204).end()
  })

  return router
}

/** The channel of a project, chosen by its manager or an admin (point 3). */
export function projectSlackRouter({ db, slack }: Deps) {
  const router = Router()

  async function load(res: Response, projectId: string) {
    const s = await scopeOf(db, sessionOf(res))
    return { s, ...(await loadProject(db, s, projectId)) }
  }

  async function status(projectId: string, organizationId: string, canChange: boolean) {
    const [[connection], [channel]] = await Promise.all([
      db
        .select({ teamName: schema.slackConnection.teamName })
        .from(schema.slackConnection)
        .where(eq(schema.slackConnection.organizationId, organizationId)),
      db
        .select({ id: schema.slackChannel.channelId, name: schema.slackChannel.channelName })
        .from(schema.slackChannel)
        .where(eq(schema.slackChannel.projectId, projectId)),
    ])
    return { connected: !!connection, channel: channel ?? null, canChange }
  }

  async function channelsOf(organizationId: string) {
    const api = await createSlackApi(db, slack, organizationId)
    if (!api) throw new HttpError(409, 'slack_not_connected')
    return api.channels().catch(() => {
      throw new HttpError(502, 'slack_unreachable')
    })
  }

  router.get('/:projectId/slack', async (req, res) => {
    const { s, project, access } = await load(res, req.params.projectId)
    res.json(await status(project.id, s.organizationId, canEditProject(access)))
  })

  router.get('/:projectId/slack/channels', async (req, res) => {
    const { s, access } = await load(res, req.params.projectId)
    if (!canEditProject(access)) throw new HttpError(403, 'forbidden')
    res.json({ channels: await channelsOf(s.organizationId) })
  })

  router.put('/:projectId/slack', async (req, res) => {
    const body = parseBody(z.object({ channelId: z.string().max(40).nullable() }), req.body)
    const { s, project, access } = await load(res, req.params.projectId)
    if (!canEditProject(access)) throw new HttpError(403, 'forbidden')
    if (body.channelId === null) {
      await db.delete(schema.slackChannel).where(eq(schema.slackChannel.projectId, project.id))
    } else {
      const channel = (await channelsOf(s.organizationId)).find((c) => c.id === body.channelId)
      if (!channel) throw new HttpError(400, 'slack_channel_not_found')
      const values = { channelId: channel.id, channelName: channel.name }
      await db
        .insert(schema.slackChannel)
        .values({ projectId: project.id, organizationId: s.organizationId, ...values })
        .onConflictDoUpdate({ target: schema.slackChannel.projectId, set: values })
    }
    res.json(await status(project.id, s.organizationId, true))
  })

  return router
}
