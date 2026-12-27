import { purgeTrashedMeetings, schema } from '@repo/db'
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

  it('sends the minutes to the chosen participants, never the notes, as often as asked', async () => {
    const id = await meeting(lea)
    await lea
      .put(`${base()}/${id}/attendees`)
      .send({
        attendees: [
          { userId: ids.lea, status: 'present' },
          { userId: ids.tom, status: 'excused' },
          { userId: ids.gil, status: 'invited' },
        ],
      })
      .expect(204)
    await lea.post(`${base()}/${id}/decisions`).send({ body: 'On garde B' }).expect(201)
    await lea
      .post(`${base()}/${id}/actions`)
      .send({ body: 'Livrer', assigneeId: ids.tom, dueDate: '2026-12-10', done: false })
      .expect(201)
    const mails = () => t.emails.filter((job) => job.template === 'meeting-minutes')
    t.emails.length = 0
    const sent = await lea
      .post(`${base()}/${id}/minutes`)
      .send({ userIds: [ids.lea, ids.tom, ids.gil], timeZone: 'Europe/Paris' })
      .expect(200)
    expect(sent.body).toEqual({ sent: 3, failed: 0 })
    const byAddress = Object.fromEntries(mails().map((job) => [job.to, job.data]))
    expect(byAddress[TOM.email]).toMatchObject({
      decisions: ['On garde B'],
      actions: [{ body: 'Livrer', mine: true, assigneeName: 'Thomas Roux' }],
      url: expect.stringContaining(`reunion=${id}`),
    })
    expect(byAddress[LEA.email]?.actions[0]?.mine).toBe(false)
    // A guest cannot open the page: the mail carries no link.
    expect(byAddress[GIL.email]?.url).toBeNull()
    expect((await detail(lea, id)).meeting.minutesSentAt).not.toBeNull()

    // Again, to one person only (a correction): the choice is theirs, there is no limit.
    t.emails.length = 0
    await lea
      .post(`${base()}/${id}/minutes`)
      .send({ userIds: [ids.tom] })
      .expect(200)
    expect(mails().map((job) => job.to)).toEqual([TOM.email])
    // Only to people who were in the meeting.
    await lea
      .post(`${base()}/${id}/minutes`)
      .send({ userIds: [ids.eve] })
      .expect(400)
    // Guests and the direction do not send.
    await gil
      .post(`${base()}/${id}/minutes`)
      .send({ userIds: [ids.tom] })
      .expect(404)
    await eve
      .post(`${base()}/${id}/minutes`)
      .send({ userIds: [ids.tom] })
      .expect(403)
  })

  it('does not say the minutes left when the mail queue is down', async () => {
    const id = await meeting(lea)
    await lea
      .put(`${base()}/${id}/attendees`)
      .send({ attendees: [{ userId: ids.tom, status: 'invited' }] })
      .expect(204)
    t.mailQueue.down = true
    await lea
      .post(`${base()}/${id}/minutes`)
      .send({ userIds: [ids.tom] })
      .expect(502)
    expect((await detail(lea, id)).meeting.minutesSentAt).toBeNull()
  })

  it('starts a meeting whenever it really begins, even long before its hour', async () => {
    const id = await meeting(lea)
    await lea.post(`${base()}/${id}/status`).send({ status: 'live' }).expect(204)
    const live = (await detail(lea, id)).meeting
    expect(live.status).toBe('live')
    const startedAt = live.startedAt
    expect(startedAt).not.toBeNull()
    // Finished, then reopened: it is under way again, from its first start.
    await lea.post(`${base()}/${id}/status`).send({ status: 'done' }).expect(204)
    await lea.post(`${base()}/${id}/status`).send({ status: 'live' }).expect(204)
    expect((await detail(lea, id)).meeting).toMatchObject({
      status: 'live',
      startedAt,
      finishedAt: null,
    })
    // Never started: it can still be finished (minutes written afterwards).
    const late = await meeting(lea)
    await lea.post(`${base()}/${late}/status`).send({ status: 'done' }).expect(204)
    expect((await detail(lea, late)).meeting.startedAt).toBeNull()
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
    // The text is the one field a new row cannot do without; a change may leave it out.
    await lea.post(`${base()}/${id}/agenda`).send({ done: true }).expect(400)
    await lea.post(`${base()}/${id}/actions`).send({ assigneeId: ids.tom }).expect(400)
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

  it('puts a meeting in the trash, hidden everywhere, and restores it whole', async () => {
    const id = await meeting()
    await lea.post(`${base()}/${id}/decisions`).send({ body: 'On garde la date' }).expect(201)
    await lea.post(`${base()}/${id}/actions`).send({ body: 'Faire' }).expect(201)
    await lea.post(`${base()}/${id}/actions/tasks`).expect(201)
    await lea.delete(`${base()}/${id}`).expect(204)

    await lea.get(`${base()}/${id}`).expect(404)
    expect((await lea.get(base()).expect(200)).body.meetings).toEqual([])
    const decisions = () => lea.get(`/api/projects/${projectId}/decisions`).expect(200)
    expect((await decisions()).body.decisions).toEqual([])
    expect((await lea.get(`/api/projects/${projectId}/tasks`)).body.tasks).toHaveLength(1)
    const trash = async (agent: Agent) => (await agent.get('/api/trash').expect(200)).body.items
    expect(await trash(lea)).toMatchObject([{ type: 'meeting', id, name: 'Point hebdo' }])
    expect(await trash(eve)).toEqual([])
    expect(await trash(gil)).toEqual([])
    await eve.post(`${base()}/${id}/restore`).expect(403)
    await gil.post(`${base()}/${id}/restore`).expect(404)

    await tom.post(`${base()}/${id}/restore`).expect(204)
    expect((await detail(lea, id)).actions).toHaveLength(1)
    expect((await decisions()).body.decisions).toHaveLength(1)
    const log = (await t.auditLog()).map((entry) => entry.action)
    expect(log).toContain('meeting.deleted')
    expect(log).toContain('meeting.restored')
  })

  it('erases a meeting of the trash with its notes, by hand or after 30 days', async () => {
    const documents = () =>
      t.db.select().from(schema.document).where(eq(schema.document.kind, 'minutes'))
    const first = await meeting()
    const second = await meeting()
    await meeting()
    // Only what is in the trash can be erased.
    await lea
      .post('/api/trash/delete')
      .send({ items: [{ type: 'meeting', id: first }] })
      .expect(404)
    await lea.delete(`${base()}/${first}`).expect(204)
    await lea.delete(`${base()}/${second}`).expect(204)
    await lea
      .post('/api/trash/delete')
      .send({ items: [{ type: 'meeting', id: first }] })
      .expect(200)
    expect(await documents()).toHaveLength(2)

    expect(await purgeTrashedMeetings(t.db)).toBe(0)
    const later = new Date(Date.now() + 31 * 86_400_000)
    expect(await purgeTrashedMeetings(t.db, { now: later })).toBe(1)
    expect(await documents()).toHaveLength(1)
    const log = (await t.auditLog()).map((entry) => entry.action)
    expect(log).toContain('meeting.erased')
    expect(log).toContain('meeting.purged')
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

  describe('series', () => {
    const NEXT = { startsAt: '2026-12-10T10:00:00.000Z', endsAt: '2026-12-10T10:30:00.000Z' }
    const prepare = (agent: Agent, id: string, extra: Record<string, unknown> = {}) =>
      agent.post(`${base()}/${id}/next`).send({ ...NEXT, cadence: 'weekly', ...extra })

    it('prepares the next meeting with the same place, people and untreated points', async () => {
      const id = await meeting(lea, {
        location: 'Salle Vincennes',
        attendees: [
          { userId: ids.lea, status: 'present' },
          { userId: ids.tom, status: 'excused' },
        ],
      })
      const done = (
        await lea.post(`${base()}/${id}/agenda`).send({ title: 'Production' }).expect(201)
      ).body.id
      await lea.post(`${base()}/${id}/agenda`).send({ title: 'Recette' }).expect(201)
      await lea.patch(`${base()}/${id}/agenda/${done}`).send({ done: true }).expect(204)
      await lea.post(`${base()}/${id}/decisions`).send({ body: 'Maintenue' }).expect(201)

      const created = (await prepare(lea, id).expect(201)).body.id
      const body = await detail(lea, created)
      expect(body.meeting).toMatchObject({
        title: 'Point hebdo',
        location: 'Salle Vincennes',
        status: 'planned',
        startsAt: NEXT.startsAt,
      })
      expect(body.series).toEqual({ cadence: 'weekly' })
      // Everyone is asked again, whatever they answered; only what was left is carried.
      // In no particular order.
      expect(body.attendees).toHaveLength(2)
      expect(body.attendees).toEqual(
        expect.arrayContaining(
          [ids.lea, ids.tom].map((userId) =>
            expect.objectContaining({ userId, status: 'invited' }),
          ),
        ),
      )
      expect(body.agenda).toMatchObject([{ title: 'Recette', done: false }])
      expect(body.decisions).toEqual([])
      // The first one knows its follower.
      expect((await detail(lea, id)).next).toEqual({ id: created })
      expect((await detail(lea, id)).series).toEqual({ cadence: 'weekly' })
    })

    it('does not make the next meeting twice, and changes the rhythm of the series', async () => {
      const id = await meeting()
      const first = (await prepare(lea, id).expect(201)).body.id
      expect((await prepare(tom, id, { cadence: 'monthly' }).expect(200)).body.id).toBe(first)
      expect((await lea.get(base()).expect(200)).body.meetings).toHaveLength(2)
      // From the second one: the same series, a new rhythm.
      const second = (
        await lea
          .post(`${base()}/${first}/next`)
          .send({
            startsAt: '2027-01-10T10:00:00.000Z',
            endsAt: '2027-01-10T10:30:00.000Z',
            cadence: 'monthly',
          })
          .expect(201)
      ).body.id
      expect((await detail(lea, second)).series).toEqual({ cadence: 'monthly' })
      expect(await t.db.select().from(schema.meetingSeries)).toHaveLength(1)
    })

    it('carries the actions left undone from every earlier meeting, until they are done', async () => {
      const id = await meeting()
      const kept = (
        await lea
          .post(`${base()}/${id}/actions`)
          .send({ body: 'Appeler le client', assigneeId: ids.tom })
          .expect(201)
      ).body.id
      const ticked = (
        await lea.post(`${base()}/${id}/actions`).send({ body: 'Déjà fait' }).expect(201)
      ).body.id
      await lea.patch(`${base()}/${id}/actions/${ticked}`).send({ done: true }).expect(204)
      await lea.post(`${base()}/${id}/actions`).send({ body: 'Préparer le PV' }).expect(201)
      const withTask = (await detail(lea, id)).actions.find(
        (a: { body: string }) => a.body === 'Préparer le PV',
      ).id
      await lea.post(`${base()}/${id}/actions/${withTask}/task`).expect(201)
      await lea.post(`${base()}/${id}/status`).send({ status: 'done' }).expect(204)

      const second = (await prepare(lea, id).expect(201)).body.id
      expect((await detail(lea, second)).actions).toEqual([])
      expect((await detail(lea, second)).carried).toMatchObject([
        { body: 'Appeler le client', assigneeName: 'Thomas Roux', from: { id } },
        { body: 'Préparer le PV', task: { key: 'RSW-1' } },
      ])
      // A third meeting still shows what the first left.
      const third = (
        await lea
          .post(`${base()}/${second}/next`)
          .send({ startsAt: '2026-12-17T10:00:00.000Z', endsAt: null, cadence: 'weekly' })
          .expect(201)
      ).body.id
      expect((await detail(lea, third)).carried).toHaveLength(2)

      // Ticked from a later meeting while the first one is over: allowed to the team.
      await tom.put(`${base()}/${id}/actions/${kept}/done`).send({ done: true }).expect(204)
      expect((await detail(lea, third)).carried).toMatchObject([{ body: 'Préparer le PV' }])
      // The action with a task is ticked on its task, and then drops off.
      await lea.put(`${base()}/${id}/actions/${withTask}/done`).send({ done: true }).expect(409)
      const taskId = (await detail(lea, id)).actions.find((a: { id: string }) => a.id === withTask)
        .task.id
      await lea
        .patch(`/api/projects/${projectId}/tasks/${taskId}`)
        .send({ status: 'done' })
        .expect(200)
      expect((await detail(lea, third)).carried).toEqual([])
    })

    it('keeps the rules of access, and asks for a later date', async () => {
      const id = await meeting()
      await eve
        .post(`${base()}/${id}/next`)
        .send({ ...NEXT, cadence: 'weekly' })
        .expect(403)
      await gil
        .post(`${base()}/${id}/next`)
        .send({ ...NEXT, cadence: 'weekly' })
        .expect(404)
      await prepare(lea, id, { cadence: 'daily' }).expect(400)
      await prepare(lea, id, { startsAt: STARTS }).expect(400)
      await lea
        .put(`${base()}/${id}/actions/00000000-0000-4000-8000-000000000000/done`)
        .send({ done: true })
        .expect(404)
    })
  })

  it('lists the decisions of every meeting, the latest meeting first, to the team and the direction', async () => {
    const first = await meeting()
    const second = await meeting(tom, {
      title: 'Recette',
      startsAt: '2026-12-08T09:00:00.000Z',
    })
    await lea.post(`${base()}/${first}/decisions`).send({ body: 'Recette maintenue' }).expect(201)
    await lea.post(`${base()}/${first}/decisions`).send({ body: 'Budget gelé' }).expect(201)
    await tom.post(`${base()}/${second}/decisions`).send({ body: 'Livraison le 15' }).expect(201)
    await lea.post(`${base()}/${second}/actions`).send({ body: 'Pas une décision' }).expect(201)
    const url = `/api/projects/${projectId}/decisions`
    const { decisions } = (await lea.get(url).expect(200)).body
    expect(decisions.map((d: { body: string }) => d.body)).toEqual([
      'Livraison le 15',
      'Recette maintenue',
      'Budget gelé',
    ])
    expect(decisions[0]).toMatchObject({
      authorName: 'Thomas Roux',
      meeting: { id: second, title: 'Recette', participants: 1 },
    })
    expect((await eve.get(url).expect(200)).body.decisions).toHaveLength(3)
    await gil.get(url).expect(404)
    // Another project's decisions are not these.
    const other = (
      await lea
        .post('/api/projects')
        .send({ name: 'Autre', code: 'AUT', phases: [{ name: 'A' }] })
        .expect(201)
    ).body.id
    expect((await lea.get(`/api/projects/${other}/decisions`).expect(200)).body.decisions).toEqual(
      [],
    )
  })
})
