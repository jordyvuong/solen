import { describe, expect, it } from 'vitest'
import { PALETTE_FOUND_TASKS, PALETTE_IDLE_TASKS, paletteTasks } from './palette'

const tasks = Array.from({ length: 150 }, (_, index) => ({
  key: `DAS-${index + 1}`,
  status: index % 2 === 0 ? 'done' : 'todo',
}))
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
})
