import { describe, expect, it } from 'vitest'
import { backupHealth } from './backup'

const now = new Date('2027-01-03T08:00:00Z')
const run = (finishedAt: string, succeeded = true) => ({
  finishedAt: new Date(finishedAt),
  succeeded,
})

describe('backupHealth', () => {
  it('says nothing when no backup is set up', () => {
    expect(backupHealth({ configured: false, lastRun: null, now })).toBe('off')
  })

  it("trusts last night's successful run", () => {
    const lastRun = run('2027-01-03T02:05:00Z')
    expect(backupHealth({ configured: true, lastRun, now })).toBe('ok')
  })

  it('reports a failed run', () => {
    const lastRun = run('2027-01-03T02:05:00Z', false)
    expect(backupHealth({ configured: true, lastRun, now })).toBe('failed')
  })

  it('reports a missed night, whatever the run before it did', () => {
    for (const succeeded of [true, false]) {
      const lastRun = run('2027-01-02T02:05:00Z', succeeded)
      expect(backupHealth({ configured: true, lastRun, now })).toBe('silent')
    }
  })

  it('reports a backup set up but never run', () => {
    expect(backupHealth({ configured: true, lastRun: null, now })).toBe('silent')
  })
})
