import { describe, expect, it } from 'vitest'
import { PALETTE_FOUND_TASKS, PALETTE_IDLE_TASKS, paletteTasks } from './palette'

const task = (key: string, status = 'todo') => ({
  key,
  status,
  priority: 'none' as 'none' | 'low' | 'urgent',
  dueDate: null as string | null,
  mine: false,
})
const tasks = Array.from({ length: 150 }, (_, index) =>
  task(`DAS-${index + 1}`, index % 2 === 0 ? 'done' : 'todo'),
)
const byKey = (task: { key: string }, search: string) =>
  task.key.toLowerCase().includes(search.toLowerCase()) ? 1 : 0

describe('paletteTasks', () => {
  it('lists only the first open tasks while nothing is typed', () => {
    const { shown, hidden } = paletteTasks(tasks, '  ', byKey)
    expect(shown).toHaveLength(PALETTE_IDLE_TASKS)
    expect(shown.every((task) => task.status !== 'done')).toBe(true)
    expect(hidden).toBe(150 - PALETTE_IDLE_TASKS)
  })

  it('caps the matches and counts the others', () => {
    const { shown, hidden } = paletteTasks(tasks, 'das', byKey)
    expect(shown).toHaveLength(PALETTE_FOUND_TASKS)
    expect(hidden).toBe(150 - PALETTE_FOUND_TASKS)
    expect(shown.every((task) => task.status !== 'done')).toBe(true)
  })

  it('puts the key typed in full first, done or not', () => {
    // DAS-1 is done, and DAS-10, DAS-100… match as well.
    expect(paletteTasks(tasks, 'das-1', byKey).shown[0]?.key).toBe('DAS-1')
  })

  it('reaches a task far down the list', () => {
    expect(paletteTasks(tasks, 'DAS-149', byKey)).toEqual({ shown: [tasks[148]], hidden: 0 })
  })

  const ranked = [
    task('A-1'),
    { ...task('A-2'), priority: 'urgent' as const },
    { ...task('A-3'), mine: true, dueDate: '2027-02-01' },
    { ...task('A-4'), mine: true },
    { ...task('A-5'), mine: true, priority: 'low' as const },
    { ...task('A-6'), dueDate: '2027-01-05' },
  ]
  const keys = (list: { key: string }[]) => list.map((item) => item.key)

  it('lists one’s own first, then by priority and due date', () => {
    expect(keys(paletteTasks(ranked, '', byKey).shown)).toEqual(['A-5', 'A-3', 'A-4', 'A-2', 'A-6'])
  })

  it('lets urgency settle equal matches only', () => {
    expect(keys(paletteTasks(ranked, 'a-', byKey).shown)[0]).toBe('A-2')
    const closer = (item: { key: string }) => (item.key === 'A-1' ? 2 : 1)
    expect(keys(paletteTasks(ranked, 'a', closer).shown)[0]).toBe('A-1')
  })
})
