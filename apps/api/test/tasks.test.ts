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
})

interface Project {
  id: string
  phases: { id: string; criteria: { id: string; status: string }[] }[]
}
interface Task {
  id: string
  key: string
  number: number
  status: string
  phaseId: string | null
  criterionId: string | null
  completedAt: string | null
}

/** Léa manages "Refonte du site web" (RSW), started: Cadrage is open. Thomas contributes, Gil is a guest. */
async function startedProject() {
  const project = (
    await lea
      .post('/api/projects')
      .send({
        name: 'Refonte du site web',
        code: 'RSW',
        phases: [{ name: 'Cadrage', criteria: ['Maquettes validées'] }, { name: 'Production' }],
        members: [
          { userId: ids.tom, role: 'contributor' },
          { userId: ids.gil, role: 'guest' },
        ],
      })
      .expect(201)
  ).body as Project
  await lea.post(`/api/projects/${project.id}/start`).expect(204)
  return (await lea.get(`/api/projects/${project.id}`)).body as Project
}

const tasksOf = async (agent: Agent, projectId: string) =>
  (await agent.get(`/api/projects/${projectId}/tasks`).expect(200)).body.tasks as Task[]

describe('creating tasks', () => {
  it('numbers them from the project code, in the phase in progress', async () => {
    const project = await startedProject()
    const first = (
      await tom
        .post(`/api/projects/${project.id}/tasks`)
        .send({ title: 'Maquette accueil' })
        .expect(201)
    ).body as Task
    const second = (
      await lea
        .post(`/api/projects/${project.id}/tasks`)
        .send({ title: 'Choisir l’hébergeur', phaseId: null })
        .expect(201)
    ).body as Task
    expect([first.key, second.key]).toEqual(['RSW-1', 'RSW-2'])
    expect(first.phaseId).toBe(project.phases[0]?.id)
    // Across phases when asked.
    expect(second.phaseId).toBeNull()
  })

  it('is for the team: guests and the direction read', async () => {
    const project = await startedProject()
    for (const agent of [gil, eve]) {
      await agent.post(`/api/projects/${project.id}/tasks`).send({ title: 'Non' }).expect(403)
      await agent.get(`/api/projects/${project.id}/tasks`).expect(200)
    }
  })

  it('takes an assignee, a phase and a criterion of the project only', async () => {
    const project = await startedProject()
    const base = `/api/projects/${project.id}/tasks`
    await lea.post(base).send({ title: 'X', assigneeId: ids.eve }).expect(400, {
      error: 'assignee_not_in_project',
    })
    // A criterion of Cadrage for a task of Production.
    await lea
      .post(base)
      .send({
        title: 'X',
        phaseId: project.phases[1]?.id,
        criterionId: project.phases[0]?.criteria[0]?.id,
      })
      .expect(400, { error: 'criterion_not_in_phase' })
  })
})

describe('working on a task', () => {
  it('moves through the board and tells its activity', async () => {
    const project = await startedProject()
    const task = (
      await lea
        .post(`/api/projects/${project.id}/tasks`)
        .send({ title: 'Maquette accueil' })
        .expect(201)
    ).body as Task
    const url = `/api/projects/${project.id}/tasks/${task.id}`
    await tom.patch(url).send({ status: 'in_progress', assigneeId: ids.tom, rank: 5 }).expect(200)
    const done = (await tom.patch(url).send({ status: 'done' }).expect(200)).body as Task
    expect(done.completedAt).not.toBeNull()

    const detail = (await lea.get(url).expect(200)).body
    expect(detail.events.map((e: { kind: string }) => e.kind)).toEqual([
      'created',
      'status',
      'assignee',
      'status',
    ])
    expect(detail.events[1]).toMatchObject({
      actorName: TOM.name,
      data: { from: 'todo', to: 'in_progress' },
    })
  })

  it('has sub-tasks, counted on its card', async () => {
    const project = await startedProject()
    const task = (
      await lea.post(`/api/projects/${project.id}/tasks`).send({ title: 'Rendu' }).expect(201)
    ).body as Task
    const url = `/api/projects/${project.id}/tasks/${task.id}/checklist`
    const a = (await tom.post(url).send({ label: 'Éclairage' }).expect(201)).body
    await tom.post(url).send({ label: 'Export' }).expect(201)
    await tom.patch(`${url}/${a.id}`).send({ done: true }).expect(200)
    const [card] = await tasksOf(lea, project.id)
    expect(card).toMatchObject({ checklist: { total: 2, done: 1 }, description: null })
    await tom.delete(`${url}/${a.id}`).expect(204)
    expect((await tasksOf(lea, project.id))[0]).toMatchObject({ checklist: { total: 1, done: 0 } })
  })

  it('waits on other tasks, never in a loop', async () => {
    const project = await startedProject()
    const create = async (title: string) =>
      (await lea.post(`/api/projects/${project.id}/tasks`).send({ title }).expect(201)).body as Task
    const [a, b] = [await create('A'), await create('B')]
    await lea
      .put(`/api/projects/${project.id}/tasks/${b.id}/blockers`)
      .send({ taskIds: [a.id] })
      .expect(200)
    await lea
      .put(`/api/projects/${project.id}/tasks/${a.id}/blockers`)
      .send({ taskIds: [b.id] })
      .expect(400, { error: 'dependency_cycle' })
    const cards = await tasksOf(lea, project.id)
    expect(cards.find((c) => c.id === b.id)).toMatchObject({ blocked: true, blockedBy: [a.id] })
  })

  it('is commented by whoever sees it, edited by its author only', async () => {
    const project = await startedProject()
    const task = (
      await lea.post(`/api/projects/${project.id}/tasks`).send({ title: 'Rendu' }).expect(201)
    ).body as Task
    const url = `/api/projects/${project.id}/tasks/${task.id}/comments`
    const comment = (await gil.post(url).send({ body: 'Pour quand ?' }).expect(201)).body
    await lea.patch(`${url}/${comment.id}`).send({ body: 'Changé' }).expect(404)
    await gil.patch(`${url}/${comment.id}`).send({ body: 'Pour quand, svp ?' }).expect(200)
    const detail = (await lea.get(`/api/projects/${project.id}/tasks/${task.id}`)).body
    expect(detail.comments).toMatchObject([{ authorName: GIL.name, body: 'Pour quand, svp ?' }])
  })

  it('writes to the people a comment names with @, once, never to its author', async () => {
    const project = await startedProject()
    const task = (
      await lea.post(`/api/projects/${project.id}/tasks`).send({ title: 'Rendu' }).expect(201)
    ).body as Task
    const url = `/api/projects/${project.id}/tasks/${task.id}/comments`
    t.emails.length = 0
    const comment = (
      await lea
        .post(url)
        .send({ body: `Peux-tu regarder, @${TOM.name} ? Et @${LEA.name} ?` })
        .expect(201)
    ).body
    const mails = () => t.emails.filter((job) => job.template === 'task-mention')
    expect(mails()).toHaveLength(1)
    expect(mails()[0]).toMatchObject({
      to: TOM.email,
      data: { authorName: LEA.name, taskTitle: 'Rendu', taskKey: expect.stringMatching(/-\d+$/) },
    })
    const detail = (await lea.get(`/api/projects/${project.id}/tasks/${task.id}`)).body
    expect(detail.comments[0].mentions).toEqual([TOM.name])
    // An edit writes only to the names it adds; someone outside the project is never named.
    t.emails.length = 0
    await lea
      .patch(`${url}/${comment.id}`)
      .send({ body: `Peux-tu regarder, @${TOM.name} ? @${GIL.name} aussi, pas @${EVE.name}.` })
      .expect(200)
    expect(mails()).toMatchObject([{ to: GIL.email }])
  })

  it('is deleted with a trace, and restored', async () => {
    const project = await startedProject()
    const task = (
      await lea.post(`/api/projects/${project.id}/tasks`).send({ title: 'Rendu' }).expect(201)
    ).body as Task
    await tom.delete(`/api/projects/${project.id}/tasks/${task.id}`).expect(204)
    expect(await tasksOf(lea, project.id)).toEqual([])
    expect((await t.auditLog()).map((e) => e.action)).toContain('task.deleted')
    await tom.post(`/api/projects/${project.id}/tasks/${task.id}/restore`).expect(204)
    expect(await tasksOf(lea, project.id)).toHaveLength(1)
  })
})

describe('tasks as proof', () => {
  it('check their criterion once all done, and uncheck it if one reopens', async () => {
    const project = await startedProject()
    const criterion = project.phases[0]?.criteria[0]
    const create = async (title: string) =>
      (
        await lea
          .post(`/api/projects/${project.id}/tasks`)
          .send({ title, criterionId: criterion?.id })
          .expect(201)
      ).body as Task
    const [a, b] = [await create('Maquette accueil'), await create('Maquette contact')]
    const status = async () =>
      (await lea.get(`/api/projects/${project.id}`)).body.phases[0].criteria[0].status
    const move = (task: Task, to: string) =>
      tom.patch(`/api/projects/${project.id}/tasks/${task.id}`).send({ status: to }).expect(200)

    await move(a, 'done')
    expect(await status()).toBe('unchecked')
    await move(b, 'done')
    expect(await status()).toBe('checked')
    await move(b, 'in_review')
    expect(await status()).toBe('unchecked')
  })

  it('leave alone a criterion checked by hand', async () => {
    const project = await startedProject()
    const phase = project.phases[0]!
    const criterion = phase.criteria[0]!
    const task = (
      await lea
        .post(`/api/projects/${project.id}/tasks`)
        .send({ title: 'Maquette', criterionId: criterion.id, status: 'done' })
        .expect(201)
    ).body as Task
    await lea
      .post(`/api/projects/${project.id}/phases/${phase.id}/criteria/${criterion.id}/check`)
      .send({})
      .expect(200)
    await lea
      .patch(`/api/projects/${project.id}/tasks/${task.id}`)
      .send({ status: 'todo' })
      .expect(200)
    expect((await lea.get(`/api/projects/${project.id}`)).body.phases[0].criteria[0].status).toBe(
      'checked',
    )
  })
})

describe('reservations', () => {
  it('become tasks to lift in the next phase', async () => {
    const project = await startedProject()
    const phase = project.phases[0]!
    await lea
      .post(
        `/api/projects/${project.id}/phases/${phase.id}/criteria/${phase.criteria[0]?.id}/check`,
      )
      .send({})
      .expect(200)
    // No approver: the manager validates directly, with a reservation.
    await lea
      .post(`/api/projects/${project.id}/gates`)
      .send({ decision: 'approve_with_reservations', reservations: ['Signer le devis'] })
      .expect(201)
    const [task] = await tasksOf(lea, project.id)
    expect(task).toMatchObject({
      key: 'RSW-1',
      phaseId: project.phases[1]?.id,
      labels: ['Réserve'],
      status: 'todo',
    })
  })
})

describe('my tasks', () => {
  it('lists my open tasks across the projects I see', async () => {
    const project = await startedProject()
    const base = `/api/projects/${project.id}/tasks`
    await lea
      .post(base)
      .send({ title: 'À moi', assigneeId: ids.tom, dueDate: '2027-01-10' })
      .expect(201)
    await lea.post(base).send({ title: 'Faite', assigneeId: ids.tom, status: 'done' }).expect(201)
    await lea.post(base).send({ title: 'À Léa', assigneeId: ids.lea }).expect(201)
    const mine = (await tom.get('/api/projects/assigned-tasks').expect(200)).body
    expect(mine.tasks).toMatchObject([
      { key: 'RSW-1', title: 'À moi', projectName: 'Refonte du site web', dueDate: '2027-01-10' },
    ])
    // The one finished just now counts for this week.
    expect(mine.doneThisWeek).toBe(1)
  })

  it('says what each one waits on, and who waits on it', async () => {
    const project = await startedProject()
    const base = `/api/projects/${project.id}/tasks`
    const create = async (title: string, assigneeId: string) =>
      (await lea.post(base).send({ title, assigneeId }).expect(201)).body
    const before = await create('Avant', ids.lea)
    const mineTask = await create('À moi', ids.tom)
    const after = await create('Après', ids.lea)
    await lea
      .put(`${base}/${mineTask.id}/blockers`)
      .send({ taskIds: [before.id] })
      .expect(200)
    await lea
      .put(`${base}/${after.id}/blockers`)
      .send({ taskIds: [mineTask.id] })
      .expect(200)
    const list = async () => (await tom.get('/api/projects/assigned-tasks').expect(200)).body.tasks
    const [waiting] = await list()
    expect(waiting).toMatchObject({
      canEdit: true,
      waitsOn: [{ key: 'RSW-1', title: 'Avant' }],
    })
    expect(waiting.waitsOn[0].assignee).toBeTruthy()
    expect(waiting.awaitedBy).toHaveLength(1)
    // Finished, a blocker no longer holds anything.
    await lea.patch(`${base}/${before.id}`).send({ status: 'done' }).expect(200)
    expect((await list())[0].waitsOn).toEqual([])
  })
})

describe('a closed project', () => {
  it('freezes its tasks', async () => {
    const project = await startedProject()
    await t.db
      .update(schema.project)
      .set({ status: 'closed' })
      .where(eq(schema.project.id, project.id))
    await lea.post(`/api/projects/${project.id}/tasks`).send({ title: 'X' }).expect(409, {
      error: 'project_closed',
    })
  })
})
