import { schema } from '@repo/db'
import { eq } from 'drizzle-orm'
import type { Agent } from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { addMember, createTestApp, setUp, signIn } from './harness'

const t = createTestApp()
afterAll(() => t.close())

const LEA = { name: 'Léa Martin', email: 'lea@dupont.example', password: 'lea long secret' }
const TOM = { name: 'Thomas Roux', email: 'tom@dupont.example', password: 'tom long secret' }
const EVE = { name: 'Ève Bernard', email: 'eve@dupont.example', password: 'eve long secret' }
const GIL = { name: 'Gil Client', email: 'gil@client.example', password: 'gil long secret' }

let ids: { lea: string; tom: string; eve: string; gil: string }
let lea: Agent
let tom: Agent
let eve: Agent
let gil: Agent
let projectId: string

beforeEach(async () => {
  await t.reset()
  await setUp(t)
  ids = {
    lea: await addMember(t, LEA),
    tom: await addMember(t, TOM),
    eve: await addMember(t, EVE, 'executive'),
    gil: await addMember(t, GIL),
  }
  lea = await signIn(t, LEA.email, LEA.password)
  tom = await signIn(t, TOM.email, TOM.password)
  eve = await signIn(t, EVE.email, EVE.password)
  gil = await signIn(t, GIL.email, GIL.password)
  const project = (
    await lea
      .post('/api/projects')
      .send({
        name: 'Refonte du site web',
        code: 'RSW',
        phases: [{ name: 'Cadrage' }, { name: 'Production' }],
        members: [
          { userId: ids.tom, role: 'contributor' },
          { userId: ids.gil, role: 'guest' },
        ],
      })
      .expect(201)
  ).body
  projectId = project.id
  await lea.post(`/api/projects/${projectId}/start`).expect(204)
})

const base = () => `/api/projects/${projectId}/meetings`
const STARTS = '2026-12-03T10:00:00.000Z'

async function meeting(agent = lea, extra: Record<string, unknown> = {}) {
  const created = await agent
    .post(base())
    .send({ title: 'Point hebdo', startsAt: STARTS, ...extra })
    .expect(201)
  return created.body.id as string
}

const detail = async (agent: Agent, id: string) =>
  (await agent.get(`${base()}/${id}`).expect(200)).body

describe('meetings', () => {
  it('creates a meeting with its notes, half an hour long, its author invited', async () => {
    const id = await meeting()
    const body = await detail(lea, id)
    expect(body.meeting.title).toBe('Point hebdo')
    expect(body.meeting.status).toBe('planned')
    expect(new Date(body.meeting.endsAt).getTime() - new Date(STARTS).getTime()).toBe(1_800_000)
    expect(body.attendees.map((a: { userId: string }) => a.userId)).toEqual([ids.lea])
    expect(body.canEdit).toBe(true)
    const [document] = await t.db
      .select({ kind: schema.document.kind })
      .from(schema.document)
      .where(eq(schema.document.id, body.meeting.documentId))
    expect(document?.kind).toBe('minutes')
    const list = (await lea.get(base()).expect(200)).body
    expect(list.meetings).toHaveLength(1)
  })

  it('lets the team write, the direction read, and hides it from guests', async () => {
    const id = await meeting(tom)
    expect((await detail(eve, id)).canEdit).toBe(false)
    await eve.post(base()).send({ title: 'Non', startsAt: STARTS }).expect(403)
    await eve.delete(`${base()}/${id}`).expect(403)
    await gil.get(base()).expect(404)
    await gil.get(`${base()}/${id}`).expect(404)
  })

  it('asks project members only', async () => {
    await lea
      .post(base())
      .send({ title: 'X', startsAt: STARTS, attendees: [{ userId: 'nobody', status: 'invited' }] })
      .expect(400)
    const id = await meeting(lea, {
      attendees: [
        { userId: ids.tom, status: 'invited' },
        { userId: ids.gil, status: 'invited' },
      ],
    })
    await lea
      .put(`${base()}/${id}/attendees`)
      .send({ attendees: [{ userId: ids.tom, status: 'excused' }] })
      .expect(204)
    expect((await detail(lea, id)).attendees).toMatchObject([
      { userId: ids.tom, status: 'excused' },
    ])
  })

  it('closes a meeting, and reopens it', async () => {
    const id = await meeting(tom)
    await lea.post(`${base()}/${id}/status`).send({ status: 'done' }).expect(204)
    const done = await detail(lea, id)
    expect(done.meeting.status).toBe('done')
    expect(done.meeting.finishedAt).not.toBeNull()
    // Over: a colleague who did not write it cannot change it, its author can.
    await lea.post(`${base()}/${id}/decisions`).send({ body: 'Trop tard' }).expect(201)
    const other = await meeting(lea)
    await lea.post(`${base()}/${other}/status`).send({ status: 'done' }).expect(204)
    await tom.post(`${base()}/${other}/decisions`).send({ body: 'Non' }).expect(403)
    await tom.post(`${base()}/${id}/status`).send({ status: 'planned' }).expect(204)
    await lea.post(`${base()}/${id}/status`).send({ status: 'in_progress' }).expect(400)
  })

  it('keeps an agenda, decisions and actions, attributed to people of the team', async () => {
    const id = await meeting()
    const point = (await lea.post(`${base()}/${id}/agenda`).send({ title: 'Recette' }).expect(201))
      .body.id
    await lea.patch(`${base()}/${id}/agenda/${point}`).send({ done: true }).expect(204)
    await lea.post(`${base()}/${id}/decisions`).send({ body: 'Recette maintenue' }).expect(201)
    await lea
      .post(`${base()}/${id}/actions`)
      .send({ body: 'Préparer le PV', assigneeId: ids.tom, dueDate: '2026-12-08' })
      .expect(201)
    await lea
      .post(`${base()}/${id}/actions`)
      .send({ body: 'Au client', assigneeId: ids.gil })
      .expect(400)
    const body = await detail(lea, id)
    expect(body.agenda).toMatchObject([{ title: 'Recette', done: true }])
    expect(body.decisions).toMatchObject([{ body: 'Recette maintenue', authorId: ids.lea }])
    expect(body.actions).toMatchObject([
      { body: 'Préparer le PV', assigneeName: 'Thomas Roux', dueDate: '2026-12-08', task: null },
    ])
    const list = (await lea.get(base()).expect(200)).body.meetings[0]
    expect(list).toMatchObject({ agenda: 1, decisions: 1, actions: 1 })
    await lea.post(`${base()}/${id}/decisions`).send({ body: '' }).expect(400)
    await lea.delete(`${base()}/${id}/decisions/${body.decisions[0].id}`).expect(204)
    expect((await detail(lea, id)).decisions).toEqual([])
  })

  it('turns actions into real tasks, once, and follows their status both ways', async () => {
    const id = await meeting()
    const action = (
      await lea
        .post(`${base()}/${id}/actions`)
        .send({ body: 'Préparer le PV', assigneeId: ids.tom, dueDate: '2026-12-08' })
        .expect(201)
    ).body.id
    await lea.post(`${base()}/${id}/actions`).send({ body: 'Appeler le client' }).expect(201)
    await lea.post(`${base()}/${id}/actions/${action}/task`).expect(201)
    await lea.post(`${base()}/${id}/actions/${action}/task`).expect(409)
    // The rest, in one go.
    expect((await lea.post(`${base()}/${id}/actions/tasks`).expect(201)).body.created).toBe(1)
    const body = await detail(lea, id)
    expect(body.actions.map((a: { task: { key: string } }) => a.task.key)).toEqual([
      'RSW-1',
      'RSW-2',
    ])
    const tasks = (await lea.get(`/api/projects/${projectId}/tasks`).expect(200)).body.tasks
    expect(tasks).toHaveLength(2)
    expect(tasks[0]).toMatchObject({ title: 'Préparer le PV', assigneeId: ids.tom })
    // Done in the board: done in the minutes.
    const taskId = body.actions[0].task.id
    await lea
      .patch(`/api/projects/${projectId}/tasks/${taskId}`)
      .send({ status: 'done' })
      .expect(200)
    expect((await detail(lea, id)).actions[0].done).toBe(true)
    // Retitled in the board: retitled in the minutes.
    await lea
      .patch(`/api/projects/${projectId}/tasks/${taskId}`)
      .send({ title: 'PV de recette' })
      .expect(200)
    expect((await detail(lea, id)).actions[0].body).toBe('PV de recette')
  })

  it('deletes a meeting with its notes, logs it, and leaves its tasks', async () => {
    const id = await meeting()
    const documentId = (await detail(lea, id)).meeting.documentId
    await lea.post(`${base()}/${id}/actions`).send({ body: 'Faire' }).expect(201)
    await lea.post(`${base()}/${id}/actions/tasks`).expect(201)
    await lea.delete(`${base()}/${id}`).expect(204)
    await lea.get(`${base()}/${id}`).expect(404)
    const documents = await t.db
      .select()
      .from(schema.document)
      .where(eq(schema.document.id, documentId))
    expect(documents).toEqual([])
    expect((await lea.get(`/api/projects/${projectId}/tasks`)).body.tasks).toHaveLength(1)
    const log = await t.db.select().from(schema.auditLog)
    expect(log.some((entry) => entry.action === 'meeting.deleted')).toBe(true)
  })

  it('refuses a meeting of another project', async () => {
    const id = await meeting()
    const other = (
      await lea
        .post('/api/projects')
        .send({ name: 'Autre', code: 'AUT', phases: [{ name: 'A' }] })
        .expect(201)
    ).body.id
    await lea.get(`/api/projects/${other}/meetings/${id}`).expect(404)
  })
})
