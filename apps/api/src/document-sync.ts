import { randomUUID } from 'node:crypto'
import type { IncomingMessage, Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { ServerBlockNoteEditor } from '@blocknote/server-util'
import { SkipFurtherHooksError } from '@hocuspocus/common'
import { Hocuspocus } from '@hocuspocus/server'
import {
  canEditDocuments,
  canReadDocuments,
  DOCUMENT_RESET_CODE,
  documentBytes,
  isBlocks,
  isOrgRole,
  isReadOnly,
  MAX_DOCUMENT_BYTES,
  MAX_DOCUMENT_STATE_BYTES,
  presenceColor,
  type DocumentBlock,
  type DocumentResetReason,
} from '@repo/core'
import { schema, type Database } from '@repo/db'
import { fromNodeHeaders } from 'better-auth/node'
import { and, eq, sql, isNull } from 'drizzle-orm'
import { WebSocket, WebSocketServer } from 'ws'
import * as Y from 'yjs'
import type { Auth } from './auth/auth'
import { HttpError } from './http/errors'
import { meetingNotesSchema, syncNoteItems } from './meeting-notes'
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
/** One socket may send this much in a window; typing is a few messages a second. */
const DEFAULT_LIMITS = {
  windowMs: 10_000,
  messages: 2_000,
  bytes: 8 * 1024 * 1024,
  /** Documents one person may have open at once, all tabs together. */
  socketsPerUser: 30,
  /** People (tabs) on one document. */
  socketsPerDocument: 100,
}
const FRAGMENT = 'prosemirror'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** What a document connection carries from the handshake to the hooks. */
interface Context {
  client: SocketClient
  documentId: string
  /** One per socket: what owns a presence entry. */
  connectionId: string
}

function reject(socket: Duplex, status: 401 | 403 | 404 | 429, reason: string) {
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
 * - Every minute, and as soon as a project or the members change, a connection whose
 *   session ended or whose rights changed is closed; the page reconnects.
 * - A CRDT merges whatever it receives, so nothing is trusted: a document that can no
 *   longer be read as blocks (or is too big) is dropped and reopened from its last good
 *   save; data hidden outside the text, or a history grown too heavy, is compacted away.
 * - Presence (names, colors, cursors) is rewritten from the session, never relayed as sent.
 * - Each socket has a message and byte budget, and open sockets are capped.
 */
export function createDocumentSync({
  auth,
  db,
  appUrl,
  publish,
  limits = {},
}: {
  auth: Auth
  db: Database
  appUrl: string
  publish: (organizationId: string, message: Record<string, unknown>) => void
  limits?: Partial<typeof DEFAULT_LIMITS>
}) {
  const budget = { ...DEFAULT_LIMITS, ...limits }
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES })
  const expectedOrigin = new URL(appUrl).origin
  const blocks = ServerBlockNoteEditor.create({ schema: meetingNotesSchema })
  const connections = new Map<WebSocket, { context: Context; canEdit: boolean }>()
  /** Which socket speaks for each presence entry (Yjs client id), per document. */
  const presence = new Map<string, Map<number, string>>()
  /** Documents being dropped: no one may join until the bad copy is gone. */
  const resetting = new Set<string>()
  /** Saves under way, so shutdown can wait for them. */
  const saves = new Set<Promise<unknown>>()

  const socketsOf = (documentId: string) =>
    [...connections].filter(([, { context }]) => context.documentId === documentId)

  /** Closes every socket of a document; each page throws its copy away and opens again. */
  async function reset(documentId: string, reason: DocumentResetReason) {
    resetting.add(documentId)
    await Promise.all(
      socketsOf(documentId).map(
        ([ws]) =>
          new Promise<void>((resolve) => {
            const force = setTimeout(() => ws.terminate(), 1000)
            ws.once('close', () => {
              clearTimeout(force)
              resolve()
            })
            ws.close(DOCUMENT_RESET_CODE, reason)
          }),
      ),
    )
  }

  /** The Yjs state holds something else than the text: nothing a page of ours writes. */
  const hasHiddenData = (document: Y.Doc) =>
    [...document.share].some(
      ([name, type]) => name !== FRAGMENT && (type._start !== null || type._map.size > 0),
    )

  /** The blocks of a live document, or null when it can no longer be saved. */
  function blocksOf(document: Y.Doc) {
    try {
      const content = blocks.yDocToBlocks(document) as unknown as DocumentBlock[]
      return isBlocks(content) && documentBytes(content) <= MAX_DOCUMENT_BYTES ? content : null
    } catch {
      return null
    }
  }

  /** What the client may do with the document: null when it may not even read it. */
  async function accessTo(client: SocketClient, documentId: string) {
    if (!UUID.test(documentId)) return null
    const [row] = await db
      .select({ projectId: schema.document.projectId })
      .from(schema.document)
      .leftJoin(schema.meeting, eq(schema.meeting.documentId, schema.document.id))
      .where(
        and(
          eq(schema.document.id, documentId),
          eq(schema.document.organizationId, client.organizationId),
          // The notes of a meeting in the trash are closed to everyone.
          isNull(schema.meeting.deletedAt),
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

    async beforeHandleAwareness({ documentName, context, states, removedClients }) {
      if (!context) return
      const owners = presence.get(documentName) ?? new Map<number, string>()
      presence.set(documentName, owners)
      const { client, connectionId } = context
      const mayWrite = (clientId: number) => (owners.get(clientId) ?? connectionId) === connectionId
      for (const [clientId, state] of states) {
        // Someone else's entry (an echo, or an attempt to speak for them).
        if (!mayWrite(clientId)) {
          states.delete(clientId)
          continue
        }
        owners.set(clientId, connectionId)
        // Name and color end up in the colleagues' page (a style attribute): ours only.
        const cursor = state.cursor as { anchor?: unknown; head?: unknown } | null | undefined
        states.set(clientId, {
          ...(state.user !== undefined && {
            user: { id: client.userId, name: client.userName, color: presenceColor(client.userId) },
          }),
          ...(cursor &&
            typeof cursor.anchor === 'object' &&
            typeof cursor.head === 'object' && {
              cursor: { anchor: cursor.anchor, head: cursor.head },
            }),
        })
      }
      for (const clientId of removedClients) {
        if (owners.get(clientId) !== connectionId) removedClients.delete(clientId)
        else owners.delete(clientId)
      }
    },

    async afterUnloadDocument({ documentName }) {
      presence.delete(documentName)
      resetting.delete(documentName)
    },

    async onStoreDocument(payload) {
      const save = store(payload.documentName, payload.document, payload.lastContext)
      saves.add(save)
      try {
        await save
      } finally {
        saves.delete(save)
      }
    },
  })

  async function store(documentName: string, document: Y.Doc, lastContext: Context | undefined) {
    const content = blocksOf(document)
    if (!content) {
      // Keeping it would silently stop every later save: back to the last good one.
      console.error(`document ${documentName}: unreadable or too large, changes dropped`)
      await reset(documentName, 'rejected')
      throw new SkipFurtherHooksError()
    }
    let state = Buffer.from(Y.encodeStateAsUpdate(document))
    const compact = hasHiddenData(document) || state.length > MAX_DOCUMENT_STATE_BYTES
    if (compact) {
      console.warn(`document ${documentName}: compacted`)
      const rebuilt = blocks.blocksToYDoc(content as Parameters<typeof blocks.blocksToYDoc>[0])
      state = Buffer.from(Y.encodeStateAsUpdate(rebuilt))
    }
    const [current] = await db
      .select({ ydoc: schema.document.ydoc })
      .from(schema.document)
      .where(eq(schema.document.id, documentName))
      .limit(1)
    if (!current || current.ydoc?.equals(state)) return
    const client = lastContext?.client
    const [saved] = await db
      .update(schema.document)
      .set({
        ydoc: state,
        content,
        revision: sql`${schema.document.revision} + 1`,
        ...(client && { updatedBy: client.userId }),
        updatedAt: new Date(),
      })
      .where(eq(schema.document.id, documentName))
      .returning({
        organizationId: schema.document.organizationId,
        projectId: schema.document.projectId,
        kind: schema.document.kind,
        revision: schema.document.revision,
        updatedAt: schema.document.updatedAt,
      })
    if (saved) {
      // Carries what the page shows, so it does not fetch the whole document again.
      publish(saved.organizationId, {
        type: 'document.changed',
        projectId: saved.projectId,
        documentId: documentName,
        revision: saved.revision,
        updatedAt: saved.updatedAt.toISOString(),
        ...(client && { updatedByName: client.userName }),
      })
      // The decisions and actions written in a meeting's notes are rows too.
      if (saved.kind === 'minutes') {
        try {
          const meeting = await syncNoteItems(db, documentName, content, client?.userId ?? null)
          if (meeting) {
            publish(meeting.organizationId, {
              type: 'meeting.changed',
              projectId: meeting.projectId,
              meetingId: meeting.id,
            })
          }
        } catch (error) {
          console.error(`document ${documentName}: decisions and actions not synced`, error)
        }
      }
    }
    if (compact) {
      // The pages still hold the old history: they must not merge it back.
      await reset(documentName, 'compacted')
      throw new SkipFurtherHooksError()
    }
  }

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
    const open = [...connections.values()]
    if (
      resetting.has(documentId) ||
      open.filter(({ context }) => context.client.userId === client.userId).length >=
        budget.socketsPerUser ||
      socketsOf(documentId).length >= budget.socketsPerDocument
    ) {
      return reject(socket, 429, 'Too Many Requests')
    }

    const context: Context = { client, documentId, connectionId: randomUUID() }
    wss.handleUpgrade(req, socket, head, (ws) => {
      connections.set(ws, { context, canEdit: access.canEdit })
      const request = new Request(new URL(req.url ?? '/', appUrl), {
        headers: fromNodeHeaders(req.headers),
      })
      const connection = hocuspocus.handleConnection(ws, request, context)
      let used = { since: Date.now(), messages: 0, bytes: 0 }
      ws.on('message', (data) => {
        const message = new Uint8Array(data as Buffer)
        if (Date.now() - used.since > budget.windowMs) {
          used = { since: Date.now(), messages: 0, bytes: 0 }
        }
        used.messages += 1
        used.bytes += message.length
        if (used.messages > budget.messages || used.bytes > budget.bytes) {
          ws.close(1008, 'Too many messages')
          return
        }
        connection.handleMessage(message)
      })
      // An oversized frame (maxPayload) closes this socket, never the process.
      ws.on('error', () => ws.terminate())
      ws.on('pong', () => connection.touch())
      ws.on('close', (code, reason) => {
        connections.delete(ws)
        const owners = presence.get(documentId)
        for (const [clientId, owner] of owners ?? []) {
          if (owner === context.connectionId) owners!.delete(clientId)
        }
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
  async function recheck(organizationId?: string) {
    await Promise.all(
      [...connections]
        .filter(
          ([, { context }]) => !organizationId || context.client.organizationId === organizationId,
        )
        .map(async ([ws, { context, canEdit }]) => {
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
    /** The text of an open document, ahead of its last save (see `LiveReader`). */
    read(documentId: string) {
      const document = hocuspocus.documents.get(documentId)
      return document ? blocksOf(document) : undefined
    },
    /** Re-checks the connections now (otherwise every minute). */
    recheck,
    /** What the API publishes: a change of project or members may change who reads or writes. */
    async onPublished(organizationId: string, message: Record<string, unknown>) {
      if (message.type === 'project.changed' || message.type === 'members.changed') {
        await recheck(organizationId)
      }
    },
    /** Saves every open document, then closes the sockets. */
    async close() {
      clearInterval(timer)
      hocuspocus.flushPendingStores()
      // The saves start on the next turns of the event loop: let them, then wait for them.
      await new Promise((resolve) => setTimeout(resolve, 50))
      await Promise.allSettled(saves)
      for (const ws of connections.keys()) ws.terminate()
      await new Promise<void>((resolve) => wss.close(() => resolve()))
    },
  }
}

export type DocumentSync = ReturnType<typeof createDocumentSync>
