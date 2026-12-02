import type { IncomingMessage, Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { ServerBlockNoteEditor } from '@blocknote/server-util'
import { Hocuspocus } from '@hocuspocus/server'
import {
  canEditDocuments,
  canReadDocuments,
  documentBytes,
  isBlocks,
  isOrgRole,
  isReadOnly,
  MAX_DOCUMENT_BYTES,
  type DocumentBlock,
} from '@repo/core'
import { schema, type Database } from '@repo/db'
import { fromNodeHeaders } from 'better-auth/node'
import { and, eq, sql } from 'drizzle-orm'
import { WebSocket, WebSocketServer } from 'ws'
import * as Y from 'yjs'
import type { Auth } from './auth/auth'
import { HttpError } from './http/errors'
import { loadProject } from './http/projects'
import {
  authenticateSocket,
  DOCUMENT_SYNC_PATH,
  socketClientStillValid,
  type SocketClient,
} from './ws-auth'

/** How often open connections re-check their session and their rights. */
const RECHECK_MS = 60_000
/** Largest message a socket may send: a document is at most MAX_DOCUMENT_BYTES, and updates are smaller. */
const MAX_MESSAGE_BYTES = 2 * 1024 * 1024
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** What a document connection carries from the handshake to the hooks. */
interface Context {
  client: SocketClient
  documentId: string
}

function reject(socket: Duplex, status: 401 | 403 | 404, reason: string) {
  socket.write(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
  socket.destroy()
}

/**
 * Live editing of the documents (docs/adr/0008-documents.md): Yjs through Hocuspocus, on
 * the API's own HTTP server, one WebSocket per open document (`/ws/documents/<id>`).
 *
 * - The handshake needs the app's origin and a valid session, like the realtime socket.
 * - Rights are those of the project: the team writes, the direction reads, guests and
 *   other organizations get nothing. A read-only connection cannot change the document.
 * - The Yjs state is kept in `document.ydoc`; the blocks (`content`) are rewritten from
 *   it at each save, for everything that reads a document without Yjs.
 * - Every minute, a connection whose session ended or whose rights changed is closed;
 *   the page reconnects and gets the rights it now has.
 */
export function createDocumentSync({
  auth,
  db,
  appUrl,
  publish,
}: {
  auth: Auth
  db: Database
  appUrl: string
  publish: (organizationId: string, message: Record<string, unknown>) => void
}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES })
  const expectedOrigin = new URL(appUrl).origin
  const blocks = ServerBlockNoteEditor.create()
  const connections = new Map<WebSocket, { context: Context; canEdit: boolean }>()

  /** What the client may do with the document: null when it may not even read it. */
  async function accessTo(client: SocketClient, documentId: string) {
    if (!UUID.test(documentId)) return null
    const [row] = await db
      .select({ projectId: schema.document.projectId })
      .from(schema.document)
      .where(
        and(
          eq(schema.document.id, documentId),
          eq(schema.document.organizationId, client.organizationId),
        ),
      )
      .limit(1)
    if (!row) return null
    try {
      const [membership] = await db
        .select({ role: schema.member.role })
        .from(schema.member)
        .where(
          and(
            eq(schema.member.organizationId, client.organizationId),
            eq(schema.member.userId, client.userId),
          ),
        )
        .limit(1)
      if (!membership || !isOrgRole(membership.role)) return null
      const orgRole = membership.role
      const { project, access } = await loadProject(
        db,
        { organizationId: client.organizationId, userId: client.userId, orgRole },
        row.projectId,
      )
      if (!canReadDocuments(access)) return null
      return { canEdit: canEditDocuments(access) && !isReadOnly(project.status) }
    } catch (error) {
      if (error instanceof HttpError) return null
      throw error
    }
  }

  const hocuspocus = new Hocuspocus<Context>({
    quiet: true,
    name: 'ariane',
    // Saved a second after the last keystroke, at the latest five seconds into a long burst.
    debounce: 1000,
    maxDebounce: 5000,

    async onAuthenticate({ documentName, context, connectionConfig }) {
      // One socket, one document: the one the handshake was checked for.
      if (documentName !== context.documentId) throw new Error('forbidden')
      const access = await accessTo(context.client, documentName)
      if (!access) throw new Error('forbidden')
      connectionConfig.readOnly = !access.canEdit
    },

    async onLoadDocument({ document, documentName }) {
      const [row] = await db
        .select({ ydoc: schema.document.ydoc, content: schema.document.content })
        .from(schema.document)
        .where(eq(schema.document.id, documentName))
        .limit(1)
      if (!row) throw new Error('not_found')
      if (row.ydoc) {
        Y.applyUpdate(document, new Uint8Array(row.ydoc))
        return
      }
      // Opened live for the first time: the blocks become the Yjs document, once.
      const seed = blocks.blocksToYDoc(row.content as Parameters<typeof blocks.blocksToYDoc>[0])
      Y.applyUpdate(document, Y.encodeStateAsUpdate(seed))
      await db
        .update(schema.document)
        .set({ ydoc: Buffer.from(Y.encodeStateAsUpdate(document)) })
        .where(and(eq(schema.document.id, documentName), sql`${schema.document.ydoc} is null`))
    },

    async onStoreDocument({ document, documentName, lastContext }) {
      const state = Buffer.from(Y.encodeStateAsUpdate(document))
      const content = blocks.yDocToBlocks(document) as unknown as DocumentBlock[]
      if (!isBlocks(content) || documentBytes(content) > MAX_DOCUMENT_BYTES) {
        // Not stored: the last good version stays, and the next change tries again.
        throw new Error(`document ${documentName} is too large or malformed`)
      }
      const [current] = await db
        .select({ ydoc: schema.document.ydoc })
        .from(schema.document)
        .where(eq(schema.document.id, documentName))
        .limit(1)
      if (!current || current.ydoc?.equals(state)) return
      const userId = lastContext?.client.userId
      const [saved] = await db
        .update(schema.document)
        .set({
          ydoc: state,
          content,
          revision: sql`${schema.document.revision} + 1`,
          ...(userId && { updatedBy: userId }),
          updatedAt: new Date(),
        })
        .where(eq(schema.document.id, documentName))
        .returning({
          organizationId: schema.document.organizationId,
          projectId: schema.document.projectId,
        })
      if (saved) {
        publish(saved.organizationId, {
          type: 'document.changed',
          projectId: saved.projectId,
          documentId: documentName,
        })
      }
    },
  })

  async function onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost')
    if (!pathname.startsWith(DOCUMENT_SYNC_PATH)) return
    const documentId = pathname.slice(DOCUMENT_SYNC_PATH.length)
    // Browsers send cookies with cross-site WebSocket handshakes: check the origin.
    if (req.headers.origin !== expectedOrigin) return reject(socket, 403, 'Forbidden')
    const client = await authenticateSocket({ auth, db }, req)
    if (!client) return reject(socket, 401, 'Unauthorized')
    const access = await accessTo(client, documentId)
    if (!access) return reject(socket, 404, 'Not Found')

    const context: Context = { client, documentId }
    wss.handleUpgrade(req, socket, head, (ws) => {
      connections.set(ws, { context, canEdit: access.canEdit })
      const request = new Request(new URL(req.url ?? '/', appUrl), {
        headers: fromNodeHeaders(req.headers),
      })
      const connection = hocuspocus.handleConnection(ws, request, context)
      ws.on('message', (data) => connection.handleMessage(new Uint8Array(data as Buffer)))
      ws.on('pong', () => connection.touch())
      ws.on('close', (code, reason) => {
        connections.delete(ws)
        connection.handleClose({ code, reason: reason.toString() })
      })
    })
  }

  // Registered after the realtime socket's own handler, which leaves these paths alone.
  const attach = (server: Server) =>
    server.on('upgrade', (req, socket, head) => {
      onUpgrade(req, socket, head).catch(() => reject(socket, 401, 'Unauthorized'))
    })

  /** Closes the connections whose session ended or whose rights changed. */
  async function recheck() {
    await Promise.all(
      [...connections].map(async ([ws, { context, canEdit }]) => {
        try {
          const valid = await socketClientStillValid(db, context.client)
          const access = valid ? await accessTo(context.client, context.documentId) : null
          if (!access || access.canEdit !== canEdit) ws.close(4401, 'Access changed')
        } catch {
          // The database is unreachable: keep the connection, try again next minute.
        }
      }),
    )
  }
  const timer = setInterval(() => void recheck(), RECHECK_MS)
  timer.unref()

  return {
    attach,
    /** Re-checks every connection now (tests; otherwise every minute). */
    recheck,
    /** Saves every open document, then closes the sockets. */
    async close() {
      clearInterval(timer)
      hocuspocus.flushPendingStores()
      // The stores run in the background: give them a moment to reach the database.
      await new Promise((resolve) => setTimeout(resolve, 500))
      for (const ws of connections.keys()) ws.terminate()
      await new Promise<void>((resolve) => wss.close(() => resolve()))
    },
  }
}

export type DocumentSync = ReturnType<typeof createDocumentSync>
