import type { IncomingMessage, Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { schema, type Database } from '@repo/db'
import { fromNodeHeaders } from 'better-auth/node'
import { and, eq, gt } from 'drizzle-orm'
import { WebSocket, WebSocketServer } from 'ws'
import type { Auth } from './auth/auth'
import { twoFactorSetupRequired } from './auth/membership'

export const REALTIME_PATH = '/ws'

/** How often open connections re-check their session (sign-out, expiry, removal). */
const SESSION_RECHECK_MS = 60_000

interface Client {
  userId: string
  organizationId: string
  token: string
}

function reject(socket: Duplex, status: 401 | 403 | 404, reason: string) {
  socket.write(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
  socket.destroy()
}

/**
 * Notifies browsers of their colleagues' changes, so only the changed item is
 * refetched. A connection needs a valid session (cookie) from the app's own
 * origin, and only receives messages for its active organization.
 */
export function createRealtime({
  server,
  auth,
  db,
  appUrl,
}: {
  server: Server
  auth: Auth
  db: Database
  appUrl: string
}) {
  const wss = new WebSocketServer({ noServer: true })
  const clients = new Map<WebSocket, Client>()
  const expectedOrigin = new URL(appUrl).origin

  async function authenticate(req: IncomingMessage) {
    const session = await auth.api
      .getSession({ headers: fromNodeHeaders(req.headers) })
      .catch(() => null)
    const organizationId = session?.session.activeOrganizationId
    if (!session || !organizationId) return null
    if (await twoFactorSetupRequired(db, session.user, organizationId)) return null
    return { userId: session.user.id, organizationId, token: session.session.token }
  }

  async function onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    if (new URL(req.url ?? '/', 'http://localhost').pathname !== REALTIME_PATH) {
      return reject(socket, 404, 'Not Found')
    }
    // Browsers send cookies with cross-site WebSocket handshakes: check the origin.
    if (req.headers.origin !== expectedOrigin) return reject(socket, 403, 'Forbidden')
    const client = await authenticate(req)
    if (!client) return reject(socket, 401, 'Unauthorized')

    wss.handleUpgrade(req, socket, head, (ws) => {
      clients.set(ws, client)
      ws.on('close', () => clients.delete(ws))
      ws.send(JSON.stringify({ type: 'hello' }))
    })
  }

  server.on('upgrade', (req, socket, head) => {
    onUpgrade(req, socket, head).catch(() => reject(socket, 401, 'Unauthorized'))
  })

  /** The session still exists and its user still belongs to the organization. */
  async function stillValid(client: Client) {
    const [row] = await db
      .select({ id: schema.session.id })
      .from(schema.session)
      .innerJoin(
        schema.member,
        and(
          eq(schema.member.userId, schema.session.userId),
          eq(schema.member.organizationId, client.organizationId),
        ),
      )
      .where(and(eq(schema.session.token, client.token), gt(schema.session.expiresAt, new Date())))
      .limit(1)
    return Boolean(row)
  }

  /** A session can end while its socket stays open (sign-out, expiry, removal). */
  async function dropEnded() {
    await Promise.all(
      [...clients].map(async ([ws, client]) => {
        if (!(await stillValid(client).catch(() => true))) ws.close(4401, 'Session ended')
      }),
    )
  }
  const recheck = setInterval(() => void dropEnded(), SESSION_RECHECK_MS)
  recheck.unref()

  return {
    /** Sends a message to every connection of one organization, and to no other. */
    publish(organizationId: string, message: Record<string, unknown>) {
      const payload = JSON.stringify(message)
      for (const [ws, client] of clients) {
        if (client.organizationId === organizationId && ws.readyState === WebSocket.OPEN) {
          ws.send(payload)
        }
      }
    },
    /** Re-checks every connection now (tests; otherwise every minute). */
    dropEnded,
    async close() {
      clearInterval(recheck)
      for (const ws of clients.keys()) ws.terminate()
      await new Promise<void>((resolve) => wss.close(() => resolve()))
    },
  }
}

export type Realtime = ReturnType<typeof createRealtime>
