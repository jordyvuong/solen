import { z } from 'zod'

/**
 * Contract between the producers (api) and the consumers (worker) of background jobs.
 * The api never sends emails itself: it enqueues a job and the worker delivers it.
 */

export const QUEUES = {
  system: 'system',
  email: 'email',
  /** Copies an organization's files to its new storage (@repo/db `migrateOrganizationStorage`). */
  storageMigration: 'storage-migration',
  /** Announces the steps of a project in its Slack channel (ADR 0010). */
  slack: 'slack',
} as const

export const emailJobSchema = z.discriminatedUnion('template', [
  z.object({
    template: z.literal('verify-email'),
    to: z.email(),
    data: z.object({ name: z.string(), url: z.url() }),
  }),
  z.object({
    template: z.literal('reset-password'),
    to: z.email(),
    data: z.object({ name: z.string(), url: z.url() }),
  }),
  z.object({
    template: z.literal('magic-link'),
    to: z.email(),
    data: z.object({ name: z.string(), url: z.url() }),
  }),
  /** Sent instead of a link when the account uses two-factor authentication. */
  z.object({
    template: z.literal('magic-link-unavailable'),
    to: z.email(),
    data: z.object({ name: z.string(), url: z.url() }),
  }),
  z.object({
    template: z.literal('invitation'),
    to: z.email(),
    data: z.object({
      organizationName: z.string(),
      inviterName: z.string(),
      url: z.url(),
    }),
  }),
  /** To each approver of a gate: a decision is awaited. */
  z.object({
    template: z.literal('gate-requested'),
    to: z.email(),
    data: z.object({
      name: z.string(),
      requesterName: z.string(),
      projectName: z.string(),
      /** "le lancement", "la phase Production", "la recette". */
      subject: z.string(),
      message: z.string().nullable(),
      url: z.url(),
    }),
  }),
  /** To the requester: the gate is decided. */
  z.object({
    template: z.literal('gate-decided'),
    to: z.email(),
    data: z.object({
      name: z.string(),
      projectName: z.string(),
      subject: z.string(),
      outcome: z.enum(['approved', 'approved_with_reservations', 'rejected']),
      deciderName: z.string(),
      comment: z.string().nullable(),
      url: z.url(),
    }),
  }),
  /** To someone named with `@` in a comment on a task. */
  z.object({
    template: z.literal('task-mention'),
    to: z.email(),
    data: z.object({
      name: z.string(),
      authorName: z.string(),
      projectName: z.string(),
      /** « RSW-12 ». */
      taskKey: z.string(),
      taskTitle: z.string(),
      comment: z.string(),
      url: z.url(),
    }),
  }),
  /** To someone named with `@` in a comment on a document. */
  z.object({
    template: z.literal('document-mention'),
    to: z.email(),
    data: z.object({
      name: z.string(),
      authorName: z.string(),
      projectName: z.string(),
      /** The comment, as written. */
      comment: z.string(),
      url: z.url(),
    }),
  }),
  /** To each administrator: the scheduled backup failed, or no longer runs (ADR 0012). */
  z.object({
    template: z.literal('backup-alert'),
    to: z.email(),
    data: z.object({
      name: z.string(),
      problem: z.enum(['failed', 'silent']),
      lastSuccessAt: z.string().nullable(),
      /** The last lines the backup script said. */
      error: z.string().nullable(),
      url: z.url(),
    }),
  }),
  /** To each participant of a meeting once it is over: what was decided and who does what. */
  z.object({
    template: z.literal('meeting-minutes'),
    to: z.email(),
    data: z.object({
      name: z.string(),
      senderName: z.string(),
      projectName: z.string(),
      meetingTitle: z.string(),
      startsAt: z.string(),
      endsAt: z.string(),
      /** IANA zone the hours are told in (the sender's). */
      timeZone: z.string(),
      decisions: z.array(z.string()),
      /** The actions left to do, `YYYY-MM-DD` due dates; `mine` for the recipient's own. */
      actions: z.array(
        z.object({
          body: z.string(),
          assigneeName: z.string().nullable(),
          dueDate: z.string().nullable(),
          mine: z.boolean(),
        }),
      ),
      /** The meeting page; none for a guest, who does not see it. */
      url: z.url().nullable(),
    }),
  }),
])

export const storageMigrationJobSchema = z.object({
  organizationId: z.string().min(1),
  /** The admin who asked, for the audit trail. */
  startedBy: z.string().nullable().default(null),
})
export type StorageMigrationJob = z.infer<typeof storageMigrationJobSchema>

/** The migration reports its own failures: one attempt, a stuck one is resumed from the settings. */
export const STORAGE_MIGRATION_JOB_OPTIONS = {
  attempts: 1,
  removeOnComplete: 100,
  removeOnFail: 100,
} as const

const ids = { organizationId: z.string().min(1) }

/**
 * What happened. For a step the worker reads the current state when it sends; minutes are
 * what the sender reviewed, as for their e-mail (ADR 0010).
 */
export const slackJobSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('gate'), ...ids, gateId: z.uuid() }),
  z.object({ type: z.literal('phase-started'), ...ids, phaseId: z.uuid() }),
  z.object({ type: z.literal('project-closed'), ...ids, projectId: z.uuid() }),
  z.object({
    type: z.literal('minutes'),
    ...ids,
    meetingId: z.uuid(),
    minutes: z.object({
      meetingTitle: z.string(),
      projectName: z.string(),
      startsAt: z.string(),
      timeZone: z.string(),
      decisions: z.array(z.string()),
      actions: z.array(
        z.object({
          body: z.string(),
          assigneeName: z.string().nullable(),
          dueDate: z.string().nullable(),
        }),
      ),
      url: z.url(),
    }),
  }),
])
export type SlackJob = z.infer<typeof slackJobSchema>

/** One at a time and in order, so that a request never gets two messages. */
export const SLACK_JOB_OPTIONS = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 10_000 },
  removeOnComplete: 500,
  removeOnFail: 500,
} as const

export type EmailJob = z.infer<typeof emailJobSchema>
export type EmailTemplate = EmailJob['template']

/** Retries with exponential backoff: 30 s, 1 min, 2 min, 4 min, 8 min. */
export const EMAIL_JOB_OPTIONS = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 30_000 },
  removeOnComplete: 1000,
  removeOnFail: 5000,
} as const

/** BullMQ connection options from a redis:// URL (BullMQ ships its own ioredis). */
export function redisConnection(url: string) {
  const { hostname, port, password, username, pathname } = new URL(url)
  return {
    host: hostname,
    port: Number(port || 6379),
    username: username || undefined,
    password: password || undefined,
    db: pathname.length > 1 ? Number(pathname.slice(1)) : 0,
    maxRetriesPerRequest: null,
  }
}
