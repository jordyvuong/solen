import { describe, expect, it } from 'vitest'
import {
  canEditMeeting,
  canMoveMeeting,
  elapsedMinutes,
  meetingEnd,
  meetingMoment,
  minutesTemplate,
  nextOccurrence,
  noteItemsOf,
} from './meetings'

const team = { orgRole: 'member', projectRole: 'contributor' } as const
const manager = { orgRole: 'member', projectRole: 'project_manager' } as const
const guest = { orgRole: 'member', projectRole: 'guest' } as const
const executive = { orgRole: 'executive', projectRole: null } as const

describe('meeting minutes', () => {
  it('starts the notes with one empty paragraph', () => {
    expect(minutesTemplate()).toHaveLength(1)
  })

  it('closes and reopens', () => {
    expect(canMoveMeeting('planned', 'live')).toBe(true)
    expect(canMoveMeeting('planned', 'done')).toBe(true)
    expect(canMoveMeeting('live', 'done')).toBe(true)
    expect(canMoveMeeting('done', 'planned')).toBe(true)
    expect(canMoveMeeting('done', 'done')).toBe(false)
  })

  it('reads where a meeting stands: started by someone, not by the clock', () => {
    const meeting = { status: 'planned', startsAt: new Date('2026-12-03T10:00:00Z') } as const
    const at = (time: string) => meetingMoment(meeting, new Date(`2026-12-03T${time}:00Z`))
    expect(at('09:59')).toBe('upcoming')
    expect(at('10:00')).toBe('due')
    // Started early or late, it is under way until someone finishes it.
    expect(meetingMoment({ ...meeting, status: 'live' }, new Date('2026-12-03T09:00:00Z'))).toBe(
      'live',
    )
    expect(meetingMoment({ ...meeting, status: 'live' }, new Date('2026-12-03T17:59:00Z'))).toBe(
      'live',
    )
    // Forgotten: started and never finished.
    expect(
      meetingMoment(
        { ...meeting, status: 'live', startedAt: new Date('2026-12-03T10:05:00Z') },
        new Date('2026-12-04T09:00:00Z'),
      ),
    ).toBe('overdue')
    expect(meetingMoment({ ...meeting, status: 'done' }, new Date())).toBe('done')
  })

  it('lets the team write, not guests or the direction', () => {
    const open = { status: 'planned', createdBy: 'a' } as const
    expect(canEditMeeting(team, open, 'b')).toBe(true)
    expect(canEditMeeting(guest, open, 'b')).toBe(false)
    expect(canEditMeeting(executive, open, 'b')).toBe(false)
  })

  it('locks a finished meeting but for its author, the manager and admins', () => {
    const over = { status: 'done', createdBy: 'a' } as const
    expect(canEditMeeting(team, over, 'b')).toBe(false)
    expect(canEditMeeting(team, over, 'a')).toBe(true)
    expect(canEditMeeting(manager, over, 'b')).toBe(true)
    expect(canEditMeeting({ orgRole: 'admin', projectRole: null }, over, 'b')).toBe(true)
  })

  it('reads the decisions and actions written in the notes, in order', () => {
    const text = (value: string) => [{ type: 'text', text: value, styles: {} }]
    const items = noteItemsOf([
      { id: 'a', type: 'paragraph', content: text('Bonjour') },
      { id: 'b', type: 'decision', content: text('  On garde\n la maquette B ') },
      {
        id: 'c',
        type: 'bulletListItem',
        content: text('liste'),
        children: [
          {
            id: 'd',
            type: 'action',
            content: [
              { type: 'text', text: 'Livrer ', styles: {} },
              { type: 'link', href: 'https://x.example', content: text('la page') },
            ],
          },
        ],
      },
      { id: 'e', type: 'action', content: [] },
      { id: 'f', type: 'decision', content: text('x'.repeat(600)) },
    ] as never)
    expect(items.map(({ blockId, kind }) => [blockId, kind])).toEqual([
      ['b', 'decision'],
      ['d', 'action'],
      ['f', 'decision'],
    ])
    expect(items[0]?.text).toBe('On garde la maquette B')
    expect(items[1]?.text).toBe('Livrer la page')
    expect(items[2]?.text).toHaveLength(500)
  })

  it('counts whole minutes, never negative', () => {
    const start = new Date('2026-12-03T10:00:00Z')
    expect(elapsedMinutes(start, new Date('2026-12-03T10:18:59Z'))).toBe(18)
    expect(elapsedMinutes(start, new Date('2026-12-03T09:00:00Z'))).toBe(0)
  })

  it('gives a meeting half an hour when its end is missing or before its start', () => {
    const start = new Date('2026-12-03T10:00:00Z')
    const half = '2026-12-03T10:30:00.000Z'
    expect(meetingEnd(start, null).toISOString()).toBe(half)
    expect(meetingEnd(start, new Date('2026-12-03T09:00:00Z')).toISOString()).toBe(half)
    expect(meetingEnd(start, new Date('2026-12-03T11:00:00Z')).toISOString()).toBe(
      '2026-12-03T11:00:00.000Z',
    )
  })
})

describe('nextOccurrence', () => {
  // Built from local parts: the same result whatever the time zone of the machine.
  const at = (y: number, m: number, d: number, h = 10) => new Date(y, m - 1, d, h, 0)

  it('comes back every week or every two weeks, at the same hour', () => {
    expect(nextOccurrence(at(2026, 12, 3), 'weekly')).toEqual(at(2026, 12, 10))
    expect(nextOccurrence(at(2026, 12, 3), 'biweekly')).toEqual(at(2026, 12, 17))
  })

  it('keeps its hour across the change of hour', () => {
    expect(nextOccurrence(at(2026, 3, 26, 9), 'weekly')).toEqual(at(2026, 4, 2, 9))
    expect(nextOccurrence(at(2026, 10, 22, 9), 'weekly')).toEqual(at(2026, 10, 29, 9))
  })

  it('comes back every month on the same day, or the last one of a short month', () => {
    expect(nextOccurrence(at(2026, 12, 3), 'monthly')).toEqual(at(2027, 1, 3))
    expect(nextOccurrence(at(2026, 1, 31), 'monthly')).toEqual(at(2026, 2, 28))
    expect(nextOccurrence(at(2026, 12, 31), 'monthly')).toEqual(at(2027, 1, 31))
  })

  it('skips the dates that have gone by', () => {
    expect(nextOccurrence(at(2026, 11, 5), 'weekly', at(2026, 12, 8, 12))).toEqual(at(2026, 12, 10))
    expect(nextOccurrence(at(2026, 6, 30), 'monthly', at(2026, 12, 15))).toEqual(at(2026, 12, 30))
  })
})
