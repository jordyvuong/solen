import { decryptSecret, schema, type Database } from '@repo/db'
import { eq } from 'drizzle-orm'
import { slackSecretContext } from './connections'
import type { SlackApi, SlackGateway } from './gateway'

/** The organization's Slack, with its stored bot token; null when not connected. */
export async function createSlackApi(
  db: Database,
  { gateway, serverSecret }: { gateway: SlackGateway; serverSecret: string },
  organizationId: string,
): Promise<SlackApi | null> {
  const [row] = await db
    .select({ botToken: schema.slackConnection.botToken })
    .from(schema.slackConnection)
    .where(eq(schema.slackConnection.organizationId, organizationId))
  if (!row) return null
  return gateway.client(
    decryptSecret(row.botToken, serverSecret, slackSecretContext(organizationId, 'bot')),
  )
}
