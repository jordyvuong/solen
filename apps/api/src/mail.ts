import {
  EMAIL_JOB_OPTIONS,
  QUEUES,
  emailJobSchema,
  redisConnection,
  type EmailJob,
} from '@repo/queue'
import { Queue } from 'bullmq'

/** Producer side of the email queue: the worker renders and delivers the message. */
export function createEmailQueue(redisUrl: string) {
  const queue = new Queue<EmailJob>(QUEUES.email, { connection: redisConnection(redisUrl) })
  return {
    queue,
    async enqueueEmail(job: EmailJob) {
      const data = emailJobSchema.parse(job)
      await queue.add(data.template, data, EMAIL_JOB_OPTIONS)
    },
  }
}
