import { emailJobSchema } from '@repo/queue'
import type { Job } from 'bullmq'
import { createTransport } from 'nodemailer'
import { renderEmail } from './templates'

/** Sends queued emails through the SMTP relay (SMTP_URL), retried by BullMQ on failure. */
export function createEmailProcessor({ smtpUrl, from }: { smtpUrl: string; from: string }) {
  const transport = createTransport(smtpUrl)
  return async (job: Job) => {
    const email = emailJobSchema.parse(job.data)
    const { subject, text, html } = renderEmail(email)
    await transport.sendMail({ from, to: email.to, subject, text, html })
  }
}
