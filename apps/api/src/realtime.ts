import type { IncomingMessage, Server } from 'node:http'
import type { Duplex } from 'node:stream'
import type { Database } from '@repo/db'
import { WebSocket, WebSocketServer } from 'ws'
import type { Auth } from './auth/auth'
import {
  authenticateSocket,
  DOCUMENT_SYNC_PATH,
  socketClientStillValid,
  type SocketClient,
} from './ws-auth'

export const REALTIME_PATH = '/ws'

/** How often open connections re-check their session (sign-out, expiry, removal). */
const SESSION_RECHECK_MS = 60_000

type Client = SocketClient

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

  async function onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost')
    // The documents' own sockets have their server (document-sync.ts).
    if (pathname.startsWith(DOCUMENT_SYNC_PATH)) return
    if (pathname !== REALTIME_PATH) return reject(socket, 404, 'Not Found')
    // Browsers send cookies with cross-site WebSocket handshakes: check the origin.
    if (req.headers.origin !== expectedOrigin) return reject(socket, 403, 'Forbidden')
    const client = await authenticateSocket({ auth, db }, req)
    if (!client) return reject(socket, 401, 'Unauthorized')

    wss.handleUpgrade(req, socket, head, (ws) => {
      clients.set(ws, client)
      // A broken frame closes this socket, never the process.
      ws.on('error', () => ws.terminate())
      ws.on('close', () => clients.delete(ws))
      ws.send(JSON.stringify({ type: 'hello' }))
    })
  }

  server.on('upgrade', (req, socket, head) => {
    onUpgrade(req, socket, head).catch(() => reject(socket, 401, 'Unauthorized'))
  })

  /** A session can end while its socket stays open (sign-out, expiry, removal). */
  async function dropEnded() {
    await Promise.all(
      [...clients].map(async ([ws, client]) => {
        if (!(await socketClientStillValid(db, client).catch(() => true)))
          ws.close(4401, 'Session ended')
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
