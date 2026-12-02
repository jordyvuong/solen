import type { IncomingMessage } from 'node:http'
import { schema, type Database } from '@repo/db'
import { fromNodeHeaders } from 'better-auth/node'
import { and, eq, gt } from 'drizzle-orm'
import type { Auth } from './auth/auth'
import { twoFactorSetupRequired } from './auth/membership'

/** The documents' sockets live under this path, one per document: `/ws/documents/<id>`. */
export const DOCUMENT_SYNC_PATH = '/ws/documents/'

/** Who opened a WebSocket: the session behind it and the organization it works in. */
export interface SocketClient {
  userId: string
  userName: string
  organizationId: string
  token: string
}

/**
 * The client of a WebSocket handshake, from its session cookie; null without a valid
 * session, an active organization, or while the two-factor setup is still owed.
 */
export async function authenticateSocket(
  { auth, db }: { auth: Auth; db: Database },
  req: IncomingMessage,
): Promise<SocketClient | null> {
  const session = await auth.api
    .getSession({ headers: fromNodeHeaders(req.headers) })
    .catch(() => null)
  const organizationId = session?.session.activeOrganizationId
  if (!session || !organizationId) return null
  if (await twoFactorSetupRequired(db, session.user, organizationId)) return null
  return {
    userId: session.user.id,
    userName: session.user.name,
    organizationId,
    token: session.session.token,
  }
}

/** The session still exists and its user still belongs to the organization. */
export async function socketClientStillValid(db: Database, client: SocketClient) {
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
