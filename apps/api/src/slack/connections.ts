import { decryptSecret, schema, type Database } from '@repo/db'
import { eq } from 'drizzle-orm'
import type { SlackGateway, SlackInteraction } from './gateway'

export const slackSecretContext = (organizationId: string, token: 'bot' | 'app') =>
  `slack:${organizationId}:${token}`

type Handle = (organizationId: string, interaction: SlackInteraction) => Promise<void>

/** One Socket Mode connection per connected organization, held by the API. */
export function createSlackConnections({
  db,
  gateway,
  serverSecret,
  handle,
}: {
  db: Database
  gateway: SlackGateway
  serverSecret: string
  handle: Handle
}) {
  const open = new Map<string, { close(): Promise<void> }>()

  /** Follows the row: opens, reopens or closes the organization's connection. */
  async function refresh(organizationId: string) {
    await open.get(organizationId)?.close()
    open.delete(organizationId)
    const [row] = await db
      .select()
      .from(schema.slackConnection)
      .where(eq(schema.slackConnection.organizationId, organizationId))
    if (!row) return
    const appToken = decryptSecret(
      row.appToken,
      serverSecret,
      slackSecretContext(organizationId, 'app'),
    )
    open.set(
      organizationId,
      gateway.listen(appToken, (interaction) => handle(organizationId, interaction)),
    )
  }

  return {
    refresh,
    async start() {
      // A database not ready yet must not stop the API: Slack is one connector among others.
      const rows = await db
        .select({ organizationId: schema.slackConnection.organizationId })
        .from(schema.slackConnection)
        .catch((error: unknown) => {
          console.error('slack connections not read', (error as Error).message)
          return []
        })
      for (const { organizationId } of rows) {
        // A token that no longer decrypts (changed server secret) must not stop the others.
        await refresh(organizationId).catch((error: unknown) => {
          console.error('slack connection not opened', (error as Error).message)
        })
      }
    },
    async close() {
      await Promise.allSettled([...open.values()].map((connection) => connection.close()))
      open.clear()
    },
  }
}
