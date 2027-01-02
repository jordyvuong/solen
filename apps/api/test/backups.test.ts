import { backupAlertRecipients, backupState, recordBackupRun, schema } from '@repo/db'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { addMember, ADMIN, createTestApp, setUp } from './harness'

const app = createTestApp()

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

  it('warns the administrators only', async () => {
    await setUp(app)
    await addMember(app, { ...ADMIN, name: 'Marie', email: 'marie@example.com' })

    const recipients = await backupAlertRecipients(app.db)
    expect(recipients.map((r) => r.email)).toEqual([ADMIN.email])
  })
})
