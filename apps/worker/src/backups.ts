import { backupHealth } from '@repo/core'
import { backupAlertRecipients, backupState, type Database } from '@repo/db'
import { EMAIL_JOB_OPTIONS, emailJobSchema, type EmailJob } from '@repo/queue'
import type { Queue } from 'bullmq'

export interface BackupAlert {
  /** `failed`: a run just did. `silent`: none has run lately. */
  problem: 'failed' | 'silent'
  error: string | null
}

/** One e-mail to each administrator. */
export async function alertAdministrators(
  db: Database,
  queue: Queue<EmailJob>,
  appUrl: string,
  alert: BackupAlert,
) {
  const [recipients, { lastSuccess }] = await Promise.all([
    backupAlertRecipients(db),
    backupState(db),
  ])
  for (const { name, email } of recipients) {
    const job = emailJobSchema.parse({
      template: 'backup-alert',
      to: email,
      data: {
        name,
        ...alert,
        lastSuccessAt: lastSuccess?.finishedAt.toISOString() ?? null,
        url: `${appUrl}/parametres/sauvegardes`,
      },
    })
    await queue.add(job.template, job, EMAIL_JOB_OPTIONS)
  }
}

/**
 * Every morning: a backup that no longer runs says nothing by itself. A failed run
 * warned when it failed.
 */
export async function checkBackups(
  db: Database,
  queue: Queue<EmailJob>,
  { configured, appUrl, now = new Date() }: { configured: boolean; appUrl: string; now?: Date },
) {
  const { lastRun } = await backupState(db)
  const health = backupHealth({ configured, lastRun, now })
  if (health === 'silent') {
    await alertAdministrators(db, queue, appUrl, { problem: 'silent', error: null })
  }
  return { health }
}
