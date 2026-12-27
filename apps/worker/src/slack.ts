import { WebClient } from '@slack/web-api'
import type { SlackPoster } from '@repo/db'

/** Posts the announcements; BullMQ does the retries. */
export function createSlackPoster(): SlackPoster {
  const client = (token: string) =>
    new WebClient(token, { timeout: 10_000, retryConfig: { retries: 0 } })
  return {
    async post(token, channel, { text, blocks }) {
      const result = await client(token).chat.postMessage({
        channel,
        text,
        blocks: blocks as never,
        unfurl_links: false,
      })
      return result.ts ?? ''
    },
    async update(token, channel, ts, { text, blocks }) {
      await client(token).chat.update({ channel, ts, text, blocks: blocks as never })
    },
  }
}
