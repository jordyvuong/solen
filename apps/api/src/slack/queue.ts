import {
  QUEUES,
  redisConnection,
  SLACK_JOB_OPTIONS,
  slackJobSchema,
  type SlackJob,
} from '@repo/queue'
import { Queue } from 'bullmq'

/** Producer side of the Slack announcements: the worker sends them. */
export function createSlackQueue(redisUrl: string) {
  const queue = new Queue<SlackJob>(QUEUES.slack, { connection: redisConnection(redisUrl) })
  return {
    queue,
    async enqueueSlack(job: SlackJob) {
      const data = slackJobSchema.parse(job)
      await queue.add(data.type, data, SLACK_JOB_OPTIONS)
    },
  }
}
