import { describe, expect, it } from 'vitest'
import {
  postponeDates,
  projectHealth,
  taskSchedule,
  weekLoad,
  teamBlockers,
  teamLoad,
  monthlyCounts,
  upcoming,
} from './home'

// Wednesday 2 December 2026.
const today = '2026-12-02'

describe('projectHealth', () => {
  const base = { today, endDate: '2026-12-20', phaseEndDate: '2026-12-08', lateTasks: 0 }

  it('is on track with dates ahead and nothing late', () => {
    expect(projectHealth(base)).toBe('on_track')
    expect(projectHealth({ ...base, endDate: null, phaseEndDate: null })).toBe('on_track')
  })

  it('is to watch when a task is late', () => {
    expect(projectHealth({ ...base, lateTasks: 1 })).toBe('watch')
  })

  it('is at risk once the phase or the project is past its end', () => {
    expect(projectHealth({ ...base, phaseEndDate: '2026-12-01' })).toBe('at_risk')
    expect(projectHealth({ ...base, endDate: '2026-12-01', lateTasks: 2 })).toBe('at_risk')
    expect(projectHealth({ ...base, phaseEndDate: today })).toBe('on_track')
  })
})

describe('taskSchedule', () => {
  const task = (id: string, dueDate: string | null, priority = 'none' as const) => ({
    id,
    dueDate,
    priority,
  })

  it('splits by due date, the oldest first', () => {
    const schedule = taskSchedule(
      [
        task('later', '2026-12-07'),
        task('none', null),
        task('sunday', '2026-12-06'),
        task('today', today),
        task('yesterday', '2026-12-01'),
        task('older', '2026-11-30'),
      ],
      today,
    )
    const ids = Object.values(schedule).map((list) => list.map((t) => t.id))
    expect(ids).toEqual([['older', 'yesterday'], ['today'], ['sunday'], ['later', 'none']])
  })

  it('puts the highest priority first on a same day', () => {
    const { today: due } = taskSchedule(
      [task('low', today), { id: 'urgent', dueDate: today, priority: 'urgent' as const }],
      today,
    )
    expect(due.map((t) => t.id)).toEqual(['urgent', 'low'])
  })
})

describe('weekLoad', () => {
  it('counts what was finished and what is still due, Monday to Friday', () => {
    const week = weekLoad(today, ['2026-11-30', today], ['2026-12-01', today, '2026-12-04', null])
    expect(week.map((d) => [d.done, d.planned])).toEqual([
      [1, 0],
      [0, 0],
      [1, 1],
      [0, 0],
      [0, 1],
    ])
  })

  it('adds a weekend day only when it holds a task', () => {
    expect(weekLoad(today, ['2026-12-05'], [])).toHaveLength(6)
  })
})

describe('a team’s week', () => {
  // A Wednesday.
  const today = '2026-12-23'
  const task = (
    assigneeId: string | null,
    dueDate: string | null,
    doneOn: string | null = null,
  ) => ({
    assigneeId,
    dueDate,
    doneOn,
    status: doneOn ? 'done' : 'todo',
  })

  it('lists late tasks, then the others nobody has, each once', () => {
    const late = task(null, '2026-12-22')
    const orphan = task(null, null)
    const blockers = teamBlockers(
      [orphan, late, task('tom', '2026-12-24'), task(null, '2026-12-01', '2026-12-22')],
      today,
    )
    expect(blockers).toEqual({ late: [late], unassigned: [orphan] })
  })

  it('counts each person’s late, due and finished tasks, the most behind first', () => {
    const tasks = [
      task('tom', '2026-12-27'),
      task('tom', '2026-12-28'),
      task('tom', null, '2026-12-21'),
      task('tom', null, '2026-12-20'),
      task('eve', '2026-12-22'),
    ]
    expect(teamLoad(['tom', 'nadia', 'eve'], tasks, today)).toEqual([
      { id: 'eve', late: 1, due: 0, done: 0 },
      { id: 'tom', late: 0, due: 1, done: 1 },
      { id: 'nadia', late: 0, due: 0, done: 0 },
    ])
  })
})

describe('the direction’s dates', () => {
  it('counts by month, across the new year', () => {
    const days = ['2025-12-31', '2026-01-02', '2026-01-20', '2025-07-01']
    expect(monthlyCounts('2026-01-15', days, 3)).toEqual([
      { month: '2025-11', count: 0 },
      { month: '2025-12', count: 1 },
      { month: '2026-01', count: 2 },
    ])
  })

  it('keeps the coming thirty days, the soonest first', () => {
    const items = [null, '2026-12-23', '2027-01-22', '2027-01-23', '2026-12-22'].map((date) => ({
      date,
    }))
    expect(upcoming(items, '2026-12-23')).toEqual([{ date: '2026-12-23' }, { date: '2027-01-22' }])
  })
})

describe('putting a task off', () => {
  it('offers today, tomorrow and the Monday after', () => {
    // A Sunday: next Monday is the day after.
    expect(postponeDates('2026-12-27')).toEqual({
      today: '2026-12-27',
      tomorrow: '2026-12-28',
      nextMonday: '2026-12-28',
    })
    expect(postponeDates('2026-12-28').nextMonday).toBe('2027-01-04')
  })
})
