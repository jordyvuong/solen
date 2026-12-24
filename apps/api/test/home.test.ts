import type { Agent } from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { addMember, createTestApp, setUp, signIn } from './harness'

const t = createTestApp()
afterAll(() => t.close())

const LEA = { name: 'Léa Martin', email: 'lea@dupont.example', password: 'lea long secret' }
const TOM = { name: 'Thomas Roux', email: 'tom@dupont.example', password: 'tom long secret' }
const EVE = { name: 'Ève Bernard', email: 'eve@dupont.example', password: 'eve long secret' }

let tomId: string
let lea: Agent
let tom: Agent
let eve: Agent

beforeEach(async () => {
  await t.reset()
  await setUp(t)
  await addMember(t, LEA)
  tomId = await addMember(t, TOM)
  await addMember(t, EVE, 'executive')
  lea = await signIn(t, LEA.email, LEA.password)
  tom = await signIn(t, TOM.email, TOM.password)
  eve = await signIn(t, EVE.email, EVE.password)
})

const home = async (agent: Agent) =>
  (await agent.get('/api/projects/home').expect(200)).body as {
    projects: {
      id: string
      managed: boolean
      client: string | null
      managers: string[]
      phases: { name: string; missing: number }[]
    }[]
    passed: unknown[] | null
    completed: string[]
    team: { tasks: { key: string; assigneeId: string | null }[]; members: { userId: string }[] }
  }

describe('the home page data', () => {
  it('sends the phases of the caller’s projects and when they finished tasks', async () => {
    const project = (
      await lea
        .post('/api/projects')
        .send({
          name: 'Refonte du site web',
          code: 'RSW',
          phases: [{ name: 'Cadrage' }, { name: 'Production' }],
          members: [{ userId: tomId, role: 'contributor' }],
        })
        .expect(201)
    ).body as { id: string }
    await lea.post(`/api/projects/${project.id}/start`).expect(204)
    const task = (
      await lea
        .post(`/api/projects/${project.id}/tasks`)
        .send({ title: 'Maquette', assigneeId: tomId })
        .expect(201)
    ).body as { id: string }
    await tom
      .patch(`/api/projects/${project.id}/tasks/${task.id}`)
      .send({ status: 'done' })
      .expect(200)

    const mine = await home(tom)
    expect(mine.projects.map((p) => [p.id, p.phases.map((phase) => phase.name)])).toEqual([
      [project.id, ['Cadrage', 'Production']],
    ])
    expect(mine.completed).toHaveLength(1)
    // Someone else's finished task is not counted.
    expect((await home(lea)).completed).toEqual([])
    // The team's tasks go to who manages the project, and nobody else.
    expect((await home(lea)).projects[0]!.managed).toBe(true)
    expect((await home(lea)).team.tasks).toMatchObject([{ key: 'RSW-1', assigneeId: tomId }])
    expect((await home(lea)).team.members).toHaveLength(2)
    expect(mine.projects[0]!.managed).toBe(false)
    expect(mine.team).toEqual({ tasks: [], members: [] })
    // Only the direction reads projects it is not on, and every task of them.
    const direction = await home(eve)
    expect(direction.projects).toMatchObject([
      { id: project.id, managed: false, client: null, managers: ['Léa Martin'] },
    ])
    expect(direction.team.tasks).toHaveLength(1)
    expect(direction.passed).toEqual([])
    expect(mine.passed).toBeNull()
  })
})
