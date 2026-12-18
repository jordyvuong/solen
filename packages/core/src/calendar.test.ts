import { describe, expect, it } from 'vitest'
import { addMonths, localDay, monthGrid, moveToDay, startOfWeek, weekDays } from './calendar'

describe('calendar days', () => {
  it('starts weeks on Monday, Sunday closing the one before', () => {
    expect(startOfWeek('2026-12-14')).toBe('2026-12-14')
    expect(startOfWeek('2026-12-20')).toBe('2026-12-14')
    expect(weekDays('2027-01-01')).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ])
  })

  it('shows a month as whole weeks', () => {
    const december = monthGrid('2026-12-18')
    expect([december[0], december.at(-1), december.length]).toEqual([
      '2026-11-30',
      '2027-01-03',
      35,
    ])
    // February 2027 starts on a Monday and ends on a Sunday: nothing around it.
    expect(monthGrid('2027-02-10')).toHaveLength(28)
  })

  it('changes month without skipping a shorter one', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonths('2027-01-15', -1)).toBe('2026-12-15')
  })

  it('moves a meeting to a day, at the same local time and for as long', () => {
    const moved = moveToDay(
      new Date(2026, 11, 3, 10, 30),
      new Date(2026, 11, 3, 11, 45),
      // Across the change of hour, the time of day stays.
      '2027-04-02',
    )
    expect(localDay(moved.startsAt)).toBe('2027-04-02')
    expect([moved.startsAt.getHours(), moved.startsAt.getMinutes()]).toEqual([10, 30])
    expect(moved.endsAt.getTime() - moved.startsAt.getTime()).toBe(75 * 60_000)
  })
})
