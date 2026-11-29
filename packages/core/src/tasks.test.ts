import { describe, expect, it } from 'vitest'
import { canEditTasks, criterionFromTasks, rankBetween, taskKey, wouldCycle } from './tasks'

describe('who works on tasks', () => {
  it('is the team, guests apart, and admins', () => {
    for (const projectRole of ['project_manager', 'approver', 'contributor'] as const) {
      expect(canEditTasks({ orgRole: 'member', projectRole })).toBe(true)
    }
    expect(canEditTasks({ orgRole: 'member', projectRole: 'guest' })).toBe(false)
    expect(canEditTasks({ orgRole: 'executive', projectRole: null })).toBe(false)
    expect(canEditTasks({ orgRole: 'admin', projectRole: null })).toBe(true)
  })
})

describe('task numbers and ranks', () => {
  it('names a task by the project code', () => {
    expect(taskKey('RSW', 12)).toBe('RSW-12')
  })

  it('ranks between neighbours, or a step away from the only one', () => {
    expect(rankBetween(null, null)).toBe(0)
    expect(rankBetween(1, 2)).toBe(1.5)
    expect(rankBetween(null, 3)).toBe(2)
    expect(rankBetween(3, null)).toBe(4)
  })
})

describe('dependencies', () => {
  const edges = [
    { taskId: 'b', blockedById: 'a' },
    { taskId: 'c', blockedById: 'b' },
  ]
  it('refuses a loop, direct or not', () => {
    expect(wouldCycle(edges, 'a', 'a')).toBe(true)
    // a would wait on c, which waits on b, which waits on a.
    expect(wouldCycle(edges, 'a', 'c')).toBe(true)
    expect(wouldCycle(edges, 'a', 'b')).toBe(true)
  })
  it('accepts a new branch', () => {
    expect(wouldCycle(edges, 'c', 'a')).toBe(false)
    expect(wouldCycle(edges, 'd', 'c')).toBe(false)
  })
})

describe('criteria checked by tasks', () => {
  it('checks once every linked task is done', () => {
    expect(criterionFromTasks(['done', 'done'])).toBe('checked')
    expect(criterionFromTasks(['done', 'in_review'])).toBe('unchecked')
    expect(criterionFromTasks([])).toBe('unchecked')
  })
})
