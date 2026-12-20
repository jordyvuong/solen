import type { Agent } from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { addMember, createTestApp, setUp, signIn } from './harness'

const t = createTestApp()
afterAll(() => t.close())

const LEA = { name: 'Léa Martin', email: 'lea@dupont.example', password: 'lea long secret' }
const TOM = { name: 'Thomas Roux', email: 'tom@dupont.example', password: 'tom long secret' }
const EVE = { name: 'Ève Bernard', email: 'eve@dupont.example', password: 'eve long secret' }
const GIL = { name: 'Gil Client', email: 'gil@client.example', password: 'gil long secret' }
const ZOE = { name: 'Zoé Petit', email: 'zoe@dupont.example', password: 'zoe long secret' }

let lea: Agent
let tom: Agent
let eve: Agent
let gil: Agent
let zoe: Agent
let tomId: string
let projectId: string

beforeEach(async () => {
  await t.reset()
  await setUp(t)
  await addMember(t, LEA)
  tomId = await addMember(t, TOM)
  await addMember(t, EVE, 'executive')
  const gilId = await addMember(t, GIL)
  await addMember(t, ZOE)
  lea = await signIn(t, LEA.email, LEA.password)
  tom = await signIn(t, TOM.email, TOM.password)
  eve = await signIn(t, EVE.email, EVE.password)
  gil = await signIn(t, GIL.email, GIL.password)
  zoe = await signIn(t, ZOE.email, ZOE.password)
  const project = await lea
    .post('/api/projects')
    .send({
      name: 'Refonte du site web',
      code: 'RSW',
      endDate: '2027-03-31',
      phases: [{ name: 'Cadrage', startDate: '2027-01-04', endDate: '2027-01-29' }],
      members: [
        { userId: tomId, role: 'contributor' },
        { userId: gilId, role: 'guest' },
      ],
    })
    .expect(201)
  projectId = project.body.id
  await lea.post(`/api/projects/${projectId}/start`).expect(204)
  const tasks = `/api/projects/${projectId}/tasks`
  await lea.post(tasks).send({ title: 'Datée', assigneeId: tomId, dueDate: '2027-01-10' })
  await lea.post(tasks).send({ title: 'Sans date' }).expect(201)
  await lea
    .post(`/api/projects/${projectId}/meetings`)
    .send({ title: 'Point hebdo', startsAt: '2027-01-07T10:00:00.000Z' })
    .expect(201)
})

const calendar = async (agent: Agent) =>
  (await agent.get('/api/projects/calendar').expect(200)).body

describe('the calendar across projects', () => {
  it('gives dated tasks, phase ends and meetings, and says which are the caller’s', async () => {
    const body = await calendar(tom)
    expect(body.projects).toMatchObject([
      {
        id: projectId,
        endDate: '2027-03-31',
        member: true,
        canEditTasks: true,
        canEditMeetings: true,
      },
    ])
    expect(body.tasks).toMatchObject([
      { key: 'RSW-1', title: 'Datée', assigneeId: tomId, dueDate: '2027-01-10' },
    ])
    expect(body.phases).toMatchObject([{ name: 'Cadrage', endDate: '2027-01-29' }])
    // Tom is not invited to it.
    expect(body.meetings).toMatchObject([{ title: 'Point hebdo', attending: false }])
    expect((await calendar(lea)).meetings).toMatchObject([{ attending: true }])
  })

  it('sends a role only what it sees', async () => {
    // A guest: the board's tasks, no meetings, nothing to change.
    const guest = await calendar(gil)
    expect(guest.projects).toMatchObject([{ canEditTasks: false, canEditMeetings: false }])
    expect(guest.tasks).toHaveLength(1)
    expect(guest.meetings).toEqual([])
    // The direction sees every project without being of its team.
    const direction = await calendar(eve)
    expect(direction.projects).toMatchObject([{ member: false, canEditTasks: false }])
    expect(direction.meetings).toHaveLength(1)
    // A colleague outside the team sees nothing.
    expect(await calendar(zoe)).toEqual({ projects: [], tasks: [], phases: [], meetings: [] })
  })

  it('leaves a project in the trash out', async () => {
    await lea.delete(`/api/projects/${projectId}`).expect(204)
    expect(await calendar(lea)).toEqual({ projects: [], tasks: [], phases: [], meetings: [] })
  })
})
