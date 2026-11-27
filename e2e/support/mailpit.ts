import { expect } from '@playwright/test'
import { MAILPIT_URL } from './env'

interface Summary {
  ID: string
  Subject: string
}

/**
 * Waits for the latest email sent to `to` (whose subject contains `subject`, if
 * given) and returns its subject and first link.
 */
export async function latestEmail(to: string, subject?: string) {
  let found: Summary | undefined
  await expect
    .poll(
      async () => {
        const query = encodeURIComponent(`to:"${to}"${subject ? ` subject:"${subject}"` : ''}`)
        const response = await fetch(`${MAILPIT_URL}/api/v1/search?query=${query}`)
        const { messages } = (await response.json()) as { messages: Summary[] }
        found = messages[0]
        return found !== undefined
      },
      { message: `email to ${to}`, timeout: 15_000 },
    )
    .toBe(true)

  const message = (await (await fetch(`${MAILPIT_URL}/api/v1/message/${found!.ID}`)).json()) as {
    Subject: string
    Text: string
  }
  const link = message.Text.match(/https?:\/\/\S+/)?.[0]
  if (!link) throw new Error(`No link in "${message.Subject}"`)
  return { subject: message.Subject, link }
}
