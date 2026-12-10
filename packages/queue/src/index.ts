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
