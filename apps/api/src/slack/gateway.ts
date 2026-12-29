import { SocketModeClient } from '@slack/socket-mode'
import { WebClient } from '@slack/web-api'

/** What Solen asks of Slack, so the tests can stand in for it. */
export interface SlackApi {
  authTest(): Promise<{ teamId: string; teamName: string }>
  channels(): Promise<{ id: string; name: string; private: boolean }[]>
  user(id: string): Promise<{ email: string | null; name: string; timeZone: string | null }>
  openView(triggerId: string, view: SlackView): Promise<void>
  updateView(viewId: string, view: SlackView): Promise<void>
  reply(channelId: string, threadTs: string, text: string): Promise<void>
}

/** A Block Kit modal. */
export type SlackView = Record<string, unknown>

export interface SlackInteraction {
  body: Record<string, unknown>
  /** Answers Slack, within three seconds. */
  ack: (response?: Record<string, unknown>) => Promise<void>
}

export interface SlackGateway {
  client(botToken: string): SlackApi
  /** Throws unless the app-level token opens a Socket Mode connection. */
  checkAppToken(appToken: string): Promise<void>
  listen(
    appToken: string,
    handle: (interaction: SlackInteraction) => Promise<void>,
  ): { close(): Promise<void> }
  /** A message only the person sees, on the address Slack gave with their gesture. */
  ephemeral(responseUrl: string, text: string): Promise<void>
}

/** Fail fast: a click waits, and a request of the settings page too. */
const options = { timeout: 8000, retryConfig: { retries: 1 } }

export function createSlackGateway(): SlackGateway {
  return {
    client(botToken) {
      const web = new WebClient(botToken, options)
      return {
        async authTest() {
          const result = await web.auth.test()
          return { teamId: result.team_id ?? '', teamName: result.team ?? 'Slack' }
        },
        async channels() {
          const channels: { id: string; name: string; private: boolean }[] = []
          let cursor: string | undefined
          // Five pages: a thousand channels, more than a small company has.
          for (let page = 0; page < 5; page += 1) {
            const result = await web.conversations.list({
              types: 'public_channel,private_channel',
              exclude_archived: true,
              limit: 200,
              cursor,
            })
            for (const channel of result.channels ?? []) {
              if (!channel.id || !channel.name) continue
              channels.push({ id: channel.id, name: channel.name, private: !!channel.is_private })
            }
            cursor = result.response_metadata?.next_cursor
            if (!cursor) break
          }
          return channels.sort((a, b) => a.name.localeCompare(b.name, 'fr'))
        },
        async user(id) {
          const { user } = await web.users.info({ user: id })
          return {
            email: user?.profile?.email ?? null,
            name: user?.profile?.real_name || user?.profile?.display_name || user?.name || '',
            timeZone: user?.tz ?? null,
          }
        },
        async openView(triggerId, view) {
          await web.views.open({ trigger_id: triggerId, view: view as never })
        },
        async updateView(viewId, view) {
          await web.views.update({ view_id: viewId, view: view as never })
        },
        async reply(channelId, threadTs, text) {
          await web.chat.postMessage({
            channel: channelId,
            thread_ts: threadTs,
            text,
            unfurl_links: false,
          })
        },
      }
    },
    async checkAppToken(appToken) {
      await new WebClient(appToken, options).apps.connections.open()
    },
    listen(appToken, handle) {
      const socket = new SocketModeClient({ appToken })
      socket.on('interactive', ({ body, ack }) => {
        void handle({ body, ack }).catch((error: unknown) => {
          console.error('slack interaction failed', (error as Error).message)
        })
      })
      // A revoked token or a lost network never takes the API down.
      socket.on('error', (error: Error) => console.error('slack connection', error.message))
      socket.start().catch((error: unknown) => {
        console.error('slack connection not opened', (error as Error).message)
      })
      return { close: () => socket.disconnect() }
    },
    async ephemeral(responseUrl, text) {
      // Only Slack's own address: it comes from the payload.
      if (!responseUrl.startsWith('https://hooks.slack.com/')) return
      await fetch(responseUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ response_type: 'ephemeral', replace_original: false, text }),
        signal: AbortSignal.timeout(8000),
      })
    },
  }
}
