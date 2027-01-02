import { backupAlertRecipients, backupState, recordBackupRun, schema } from '@repo/db'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { addMember, ADMIN, createTestApp, setUp, signIn } from './harness'

const app = createTestApp({
  backups: {
    repository: 'sftp:solen@sauvegardes.exemple.fr:solen',
    keep: { daily: 7, weekly: 4, monthly: 6 },
  },
})

beforeEach(async () => {
  await app.reset()
  await app.db.delete(schema.backupRun)
})
afterAll(() => app.close())

const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000)

describe('the record of the backups', () => {
  it('keeps the last run and the last success apart', async () => {
    await recordBackupRun(app.db, { startedAt: ago(1), succeeded: true, sizeBytes: 2048 })
    await recordBackupRun(app.db, {
      startedAt: ago(0),
      succeeded: false,
      error: `${'x'.repeat(3000)}\nFatal: no route to host\n`,
    })

    const { lastRun, lastSuccess } = await backupState(app.db)
    expect(lastRun).toMatchObject({ succeeded: false, sizeBytes: null })
    expect(lastRun?.error).toHaveLength(2000)
    expect(lastRun?.error?.endsWith('no route to host')).toBe(true)
    expect(lastSuccess).toMatchObject({ succeeded: true, sizeBytes: 2048 })
  })

  it('shows the administrators where it goes and how it went', async () => {
    await setUp(app)
    const admin = await signIn(app, ADMIN.email, ADMIN.password)
    await recordBackupRun(app.db, { startedAt: ago(1), succeeded: true, sizeBytes: 2048 })
    await recordBackupRun(app.db, { startedAt: ago(0), succeeded: false, error: 'no route' })

    const { body } = await admin.get('/api/backups').expect(200)
    expect(body).toMatchObject({
      health: 'failed',
      host: 'sauvegardes.exemple.fr',
      externalFiles: null,
      runs: [{ succeeded: false, error: 'no route' }, { sizeBytes: 2048 }],
    })
    expect(JSON.stringify(body)).not.toContain('solen@')
  })

  it('shows nothing of it to the others', async () => {
    await setUp(app)
    await addMember(app, { ...ADMIN, name: 'Marie', email: 'marie@example.com' })
    const marie = await signIn(app, 'marie@example.com', ADMIN.password)
    await marie.get('/api/backups').expect(403)
  })

  it('warns the administrators only', async () => {
    await setUp(app)
    await addMember(app, { ...ADMIN, name: 'Marie', email: 'marie@example.com' })

    const recipients = await backupAlertRecipients(app.db)
    expect(recipients.map((r) => r.email)).toEqual([ADMIN.email])
  })
})
