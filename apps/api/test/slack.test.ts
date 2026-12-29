import { schema } from '@repo/db'
import { eq } from 'drizzle-orm'
import type { Agent } from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { addMember, createTestApp, setUp, signIn, ADMIN } from './harness'

const t = createTestApp()
afterAll(() => t.close())

const LEA = { name: 'Léa Martin', email: 'lea@dupont.example', password: 'lea long secret' }
const GIL = { name: 'Gil Client', email: 'gil@client.example', password: 'gil long secret' }

let claire: Agent
let lea: Agent
let gil: Agent
let ids: { lea: string; gil: string }
let organizationId: string

interface Project {
  id: string
  phases: { id: string; criteria: { id: string; status: string; evidenceUrl: string | null }[] }[]
}
let project: Project

beforeEach(async () => {
  await t.reset()
  await setUp(t)
  ids = { lea: await addMember(t, LEA), gil: await addMember(t, GIL) }
  claire = await signIn(t, ADMIN.email, ADMIN.password)
  lea = await signIn(t, LEA.email, LEA.password)
  gil = await signIn(t, GIL.email, GIL.password)
  const [organization] = await t.db.select().from(schema.organization)
  organizationId = organization!.id
  const created = await lea
    .post('/api/projects')
    .send({
      name: 'Visite Vincennes',
      code: 'VIN',
      phases: [{ name: 'Cadrage', criteria: ['Accord du client'] }],
      members: [{ userId: ids.gil, role: 'guest' }],
    })
    .expect(201)
  project = (await lea.get(`/api/projects/${created.body.id}`)).body as Project
  t.slack.people.set('ULEA', { email: 'LEA@dupont.example', name: 'Léa' })
  t.slack.people.set('UGIL', { email: GIL.email, name: 'Gil' })
  t.slack.people.set('UCLIENT', { email: 'mairie@vincennes.example', name: 'Client · Mairie' })
})

const connect = () =>
  claire.post('/api/organization/slack').send({ botToken: 'xoxb-secret', appToken: 'xapp-secret' })

const message = {
  ts: '1700000000.000100',
  text: 'On garde l’audio-description <https://exemple.fr|en deux langues> &amp; dès l’ouverture.',
  user: 'UCLIENT',
}

const shortcut = (user = 'ULEA') => ({
  type: 'message_action',
  callback_id: 'solen_keep',
  trigger_id: 'trigger',
  response_url: 'https://hooks.slack.com/actions/x',
  user: { id: user },
  team: { domain: 'atelier' },
  channel: { id: 'C1', name: 'proj-vincennes' },
  message,
})

interface View {
  private_metadata?: string
  callback_id?: string
  blocks: { block_id?: string; text?: { text: string } }[]
}

/** Submits the modal Solen opened, with these fields filled. */
function submit(values: Record<string, unknown>, user = 'ULEA') {
  const view = t.slack.opened.at(-1) as unknown as View
  return t.slackGesture(organizationId, {
    type: 'view_submission',
    user: { id: user },
    view: {
      id: 'V1',
      callback_id: view.callback_id,
      private_metadata: view.private_metadata,
      state: {
        values: Object.fromEntries(
          Object.entries(values).map(([block, value]) => [block, { value }]),
        ),
      },
    },
  })
}

const chosen = (value: string) => ({ selected_option: { value } })

describe('connecting Slack', () => {
  it('is for admins, tries the tokens, stores them encrypted and never returns them', async () => {
    await lea.get('/api/organization/slack').expect(403)
    await lea
      .post('/api/organization/slack')
      .send({ botToken: 'xoxb-a', appToken: 'xapp-a' })
      .expect(403)
    const refused = await claire
      .post('/api/organization/slack')
      .send({ botToken: 'xoxb-wrong', appToken: 'xapp-secret' })
      .expect(400)
    expect(refused.body.error).toBe('slack_bot_token')

    const connected = await connect().expect(201)
    expect(connected.body.connection.teamName).toBe('Atelier Nord')
    expect(JSON.stringify(connected.body)).not.toContain('secret')
    const [row] = await t.db.select().from(schema.slackConnection)
    expect(row!.botToken).not.toContain('xoxb-secret')
    expect(t.slack.refreshed).toEqual([organizationId])
    expect((await t.auditLog()).map((e) => e.action)).toContain('slack.connected')

    await claire.delete('/api/organization/slack').expect(204)
    expect(await t.db.select().from(schema.slackConnection)).toHaveLength(0)
  })

  it('stops whoever tries tokens over and over', async () => {
    const attempt = () =>
      claire.post('/api/organization/slack').send({ botToken: 'xoxb-wrong', appToken: 'xapp-a' })
    for (let i = 0; i < 10; i += 1) await attempt().expect(400)
    expect((await attempt().expect(429)).body.error).toBe('too_many_attempts')
  })

  it('links a channel to a project, by its manager only', async () => {
    await connect().expect(201)
    await gil.get(`/api/projects/${project.id}/slack/channels`).expect(403)
    await gil.put(`/api/projects/${project.id}/slack`).send({ channelId: 'C1' }).expect(403)
    await lea.put(`/api/projects/${project.id}/slack`).send({ channelId: 'NOPE' }).expect(400)
    const linked = await lea
      .put(`/api/projects/${project.id}/slack`)
      .send({ channelId: 'C1' })
      .expect(200)
    expect(linked.body.channel).toEqual({ id: 'C1', name: 'proj-vincennes' })
  })
})

describe('keeping a Slack message', () => {
  beforeEach(async () => {
    await connect().expect(201)
    await lea.put(`/api/projects/${project.id}/slack`).send({ channelId: 'C1' }).expect(200)
  })

  it('proposes nothing to someone without a verified Solen account or the right to write', async () => {
    await t.slackGesture(organizationId, shortcut('UCLIENT'))
    await t.slackGesture(organizationId, shortcut('UGIL'))
    const texts = t.slack.opened.map((v) => (v as unknown as View).blocks[0]?.text?.text)
    expect(texts[0]).toContain('Aucun compte Solen')
    expect(texts[1]).toContain('aucun projet')
  })

  it('adds a decision without a meeting and answers in the thread', async () => {
    await t.slackGesture(organizationId, shortcut())
    await submit({
      project: chosen(project.id),
      kind: chosen('decision'),
      decision: { value: 'Audio-description en deux langues.' },
    })

    const { decisions } = (await lea.get(`/api/projects/${project.id}/decisions`).expect(200)).body
    expect(decisions).toHaveLength(1)
    expect(decisions[0]).toMatchObject({
      body: 'Audio-description en deux langues.',
      authorName: LEA.name,
      meeting: null,
      source: {
        channelName: 'proj-vincennes',
        authorName: 'Client · Mairie',
        text: 'On garde l’audio-description en deux langues & dès l’ouverture.',
        permalink: 'https://atelier.slack.com/archives/C1/p1700000000000100',
      },
    })
    expect(t.slack.replies[0]).toMatchObject({ channelId: 'C1', threadTs: message.ts })

    // A guest does not see minutes, nor their decisions.
    await gil.delete(`/api/projects/${project.id}/decisions/${decisions[0].id}`).expect(404)
    await lea.delete(`/api/projects/${project.id}/decisions/${decisions[0].id}`).expect(204)
    expect((await t.auditLog()).map((e) => e.action)).toContain('decision.deleted')
  })

  it('proves a criterion and ticks it', async () => {
    const criterion = project.phases[0]!.criteria[0]!
    await t.slackGesture(organizationId, shortcut())
    await submit({
      project: chosen(project.id),
      kind: chosen('proof'),
      [`criterion:${project.id}`]: chosen(criterion.id),
      check: { selected_options: [{ value: 'check' }] },
    })
    const after = (await lea.get(`/api/projects/${project.id}`)).body as Project
    expect(after.phases[0]!.criteria[0]).toMatchObject({
      status: 'checked',
      evidenceUrl: 'https://atelier.slack.com/archives/C1/p1700000000000100',
    })
  })

  it('creates a task that cites the message', async () => {
    await t.slackGesture(organizationId, shortcut())
    await submit({
      project: chosen(project.id),
      kind: chosen('task'),
      title: { value: 'Prévoir l’audio-description' },
      [`assignee:${project.id}`]: chosen(ids.lea),
      due: { selected_date: '2027-01-15' },
    })
    const { tasks } = (await lea.get(`/api/projects/${project.id}/tasks`).expect(200)).body
    expect(tasks[0]).toMatchObject({ key: 'VIN-1', assigneeId: ids.lea, dueDate: '2027-01-15' })
    expect(t.slack.replies[0]!.text).toContain('VIN-1')
  })

  it('refuses a project the person cannot write in, and tells them alone when the thread is closed', async () => {
    await t.slackGesture(organizationId, shortcut())
    const answer = await submit(
      { project: chosen(project.id), kind: chosen('decision'), decision: { value: 'Non.' } },
      'UGIL',
    )
    expect(answer).toMatchObject({ response_action: 'errors' })

    t.slack.replyFails = true
    await submit({
      project: chosen(project.id),
      kind: chosen('decision'),
      decision: { value: 'Oui.' },
    })
    expect(t.slack.ephemerals).toHaveLength(1)
  })
})

describe('announcing the steps of a project', () => {
  beforeEach(async () => {
    await connect().expect(201)
    await lea.put(`/api/projects/${project.id}/slack`).send({ channelId: 'C1' }).expect(200)
  })

  const texts = () => t.slack.posts.map((p) => p.message.text)

  it('posts the request once, then updates it, without the comment of a refusal', async () => {
    await lea.post(`/api/projects/${project.id}/start`).expect(204)
    await t.runSlackAnnouncements()
    expect(texts()).toEqual(['Phase démarrée : Cadrage (Visite Vincennes)'])

    // Léa manages and approves: with Claire designated, the request waits for someone else.
    const phase = project.phases[0]!
    const [admin] = await t.db.select().from(schema.user).where(eq(schema.user.email, ADMIN.email))
    await claire
      .post(`/api/projects/${project.id}/members`)
      .send({ userId: admin!.id, role: 'approver' })
      .expect(201)
    await lea
      .put(`/api/projects/${project.id}/phases/${phase.id}/approvers`)
      .send({ userIds: [admin!.id] })
      .expect(200)
    const gate = (
      await lea
        .post(`/api/projects/${project.id}/gates`)
        .send({ message: 'Confidentiel' })
        .expect(201)
    ).body as { id: string }
    await t.runSlackAnnouncements()
    expect(texts()[1]).toBe('Validation demandée : la phase Cadrage (Visite Vincennes)')

    await claire
      .post(`/api/projects/${project.id}/gates/${gate.id}/decisions`)
      .send({ decision: 'reject', comment: 'Secret du refus' })
      .expect(200)
    await t.runSlackAnnouncements()
    expect(t.slack.posts).toHaveLength(2)
    expect(t.slack.edits).toHaveLength(1)
    expect(t.slack.edits[0]).toMatchObject({ channelId: 'C1', ts: t.slack.posts[1]!.ts })
    const sent = JSON.stringify([...t.slack.posts, ...t.slack.edits])
    expect(sent).toContain('Refusée')
    expect(sent).not.toContain('Secret du refus')
    expect(sent).not.toContain('Confidentiel')
  })

  it('writes down what Slack refuses, for the settings, until something passes', async () => {
    await lea.post(`/api/projects/${project.id}/start`).expect(204)
    const [job] = t.slack.jobs
    t.slack.postError = 'not_in_channel'
    await expect(t.runSlackAnnouncements()).rejects.toThrow('not_in_channel')
    const refused = await claire.get('/api/organization/slack').expect(200)
    expect(refused.body.connection.lastError).toBe('not_in_channel')

    t.slack.postError = null
    t.slack.jobs.push(job!)
    await t.runSlackAnnouncements()
    const after = await claire.get('/api/organization/slack').expect(200)
    expect(after.body.connection.lastError).toBeNull()
  })

  it('says nothing for a project without a channel', async () => {
    await lea.put(`/api/projects/${project.id}/slack`).send({ channelId: null }).expect(200)
    await lea.post(`/api/projects/${project.id}/start`).expect(204)
    await t.runSlackAnnouncements()
    expect(t.slack.posts).toEqual([])
  })
})

describe('publishing the minutes of a meeting', () => {
  const TOM = { name: 'Tom Petit', email: 'tom@dupont.example', password: 'tom long secret' }
  let tom: Agent
  let meetingId: string

  interface Minutes {
    proposed: { id: string; name: string } | null
    publication: { channelName: string; state: string } | null
    canChoose: boolean
  }

  beforeEach(async () => {
    await connect().expect(201)
    await lea.put(`/api/projects/${project.id}/slack`).send({ channelId: 'C1' }).expect(200)
    const tomId = await addMember(t, TOM)
    await lea
      .post(`/api/projects/${project.id}/members`)
      .send({ userId: tomId, role: 'contributor' })
      .expect(201)
    tom = await signIn(t, TOM.email, TOM.password)
    meetingId = (
      await lea
        .post(`/api/projects/${project.id}/meetings`)
        .send({ title: 'Point hebdo', startsAt: '2026-12-03T09:00:00.000Z', location: null })
        .expect(201)
    ).body.id
    await lea
      .put(`${base()}/attendees`)
      .send({ attendees: [{ userId: ids.lea, status: 'present' }] })
      .expect(204)
    await lea.post(`${base()}/decisions`).send({ body: 'Recette maintenue.' }).expect(201)
    await lea
      .post(`${base()}/actions`)
      .send({ body: 'Prêter les casques', assigneeId: ids.lea, dueDate: '2026-12-05' })
      .expect(201)
  })

  const base = (id = meetingId) => `/api/projects/${project.id}/meetings/${id}`
  const send = (agent: Agent, body: object, id = meetingId) =>
    agent.post(`${base(id)}/minutes`).send({ timeZone: 'Europe/Paris', userIds: [], ...body })
  const slackOf = async (id = meetingId) => (await lea.get(base(id)).expect(200)).body.slack
  const nextMeeting = async () =>
    (
      await lea
        .post(`${base()}/next`)
        .send({ startsAt: '2026-12-10T09:00:00.000Z', endsAt: null, cadence: 'weekly' })
        .expect(201)
    ).body.id as string

  it('posts to the channel of the project, then rewrites the same message', async () => {
    expect((await slackOf()) as Minutes).toEqual({
      proposed: { id: 'C1', name: 'proj-vincennes' },
      publication: null,
      canChoose: true,
    })
    const answer = await send(lea, { userIds: [ids.lea], slackChannelId: 'C1' }).expect(200)
    expect(answer.body).toEqual({ sent: 1, failed: 0, slack: 'queued' })
    expect((await slackOf()).publication).toEqual({
      channelName: 'proj-vincennes',
      state: 'pending',
    })

    await t.runSlackAnnouncements()
    expect((await slackOf()).publication.state).toBe('published')
    const posted = JSON.stringify(t.slack.posts)
    expect(posted).toContain('Recette maintenue.')
    expect(posted).toContain(`Prêter les casques · ${LEA.name}, 5 déc.`)

    await send(lea, { slackChannelId: 'C1' }).expect(200)
    await t.runSlackAnnouncements()
    expect(t.slack.posts).toHaveLength(1)
    expect(t.slack.edits).toHaveLength(1)
    expect(t.slack.edits[0]).toMatchObject({ channelId: 'C1', ts: t.slack.posts[0]!.ts })
  })

  it('takes another channel from the manager, and proposes it again to the series', async () => {
    await send(tom, { slackChannelId: 'C2' }).expect(403)
    expect(t.slack.jobs).toEqual([])
    await send(lea, { slackChannelId: 'NOPE' }).expect(400)
    await send(lea, { slackChannelId: 'C2' }).expect(200)
    await t.runSlackAnnouncements()
    expect(t.slack.posts[0]).toMatchObject({ channelId: 'C2' })

    const following = await nextMeeting()
    expect((await slackOf(following)).proposed).toEqual({ id: 'C2', name: 'general' })
    // The proposed channel is open to anyone who writes, even when it is not the project's.
    await send(tom, { slackChannelId: 'C2' }, following).expect(200)
  })

  it('follows the channel of the project while nobody chose another', async () => {
    await send(lea, { slackChannelId: 'C1' }).expect(200)
    const following = await nextMeeting()
    await lea.put(`/api/projects/${project.id}/slack`).send({ channelId: 'C2' }).expect(200)
    expect((await slackOf(following)).proposed).toEqual({ id: 'C2', name: 'general' })
  })

  it('says when Slack refused, and keeps the mails', async () => {
    t.slack.postError = 'not_in_channel'
    await send(lea, { userIds: [ids.lea], slackChannelId: 'C1' }).expect(200)
    await expect(t.runSlackAnnouncements()).rejects.toThrow('not_in_channel')
    expect((await slackOf()).publication.state).toBe('failed')
    expect(t.emails.filter((e) => e.template === 'meeting-minutes')).toHaveLength(1)
  })

  it('needs someone to send to, and Slack connected to publish', async () => {
    await send(lea, {}).expect(400)
    await claire.delete('/api/organization/slack').expect(204)
    expect(await slackOf()).toBeNull()
    const refused = await send(lea, { userIds: [ids.lea], slackChannelId: 'C1' }).expect(409)
    expect(refused.body.error).toBe('slack_not_connected')
    expect(t.emails.filter((e) => e.template === 'meeting-minutes')).toEqual([])
  })

  it('publishes nothing of a meeting gone to the trash meanwhile', async () => {
    await send(lea, { slackChannelId: 'C1' }).expect(200)
    await lea.delete(base()).expect(204)
    await t.runSlackAnnouncements()
    expect(t.slack.posts).toEqual([])
  })
})

describe('keeping a message for the next meeting', () => {
  beforeEach(async () => {
    await connect().expect(201)
    await lea.put(`/api/projects/${project.id}/slack`).send({ channelId: 'C1' }).expect(200)
    t.slack.people.set('ULEA', { email: LEA.email, name: 'Léa', timeZone: 'Europe/Paris' })
  })

  const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString()
  const plan = async (title: string, startsAt: string) =>
    (
      await lea
        .post(`/api/projects/${project.id}/meetings`)
        .send({ title, startsAt, location: null })
        .expect(201)
    ).body.id as string
  const meeting = async (id: string) =>
    (await lea.get(`/api/projects/${project.id}/meetings/${id}`).expect(200)).body

  /** Opens the shortcut, then picks « point à l’ordre du jour ». */
  async function chooseAgenda() {
    await t.slackGesture(organizationId, shortcut())
    const view = t.slack.opened.at(-1) as unknown as View
    await t.slackGesture(organizationId, {
      type: 'block_actions',
      user: { id: 'ULEA' },
      view: {
        id: 'V1',
        callback_id: view.callback_id,
        private_metadata: view.private_metadata,
        state: {
          values: {
            project: { value: chosen(project.id) },
            kind: { value: chosen('agenda') },
          },
        },
      },
    })
    return JSON.stringify(t.slack.updated.at(-1))
  }

  const keepPoint = (meetingId: string) =>
    submit({
      project: chosen(project.id),
      kind: chosen('agenda'),
      [`meeting:${project.id}`]: chosen(meetingId),
      point: { value: 'Tester les casques' },
    })

  it('proposes the meetings to come, the next one first, and adds the point there', async () => {
    const later = await plan('Comité de pilotage', inDays(9))
    const next = await plan('Point hebdo', inDays(2))
    await plan('Réunion passée', inDays(-2))

    const modal = await chooseAgenda()
    expect(modal.indexOf('Point hebdo · ')).toBeLessThan(modal.indexOf('Comité de pilotage · '))
    expect(modal).not.toContain('Réunion passée')

    await keepPoint(next)
    expect((await meeting(next)).agenda).toMatchObject([
      {
        title: 'Tester les casques',
        source: {
          channelName: 'proj-vincennes',
          permalink: 'https://atelier.slack.com/archives/C1/p1700000000000100',
        },
      },
    ])
    expect((await meeting(later)).agenda).toEqual([])
    expect(t.slack.replies[0]!.text).toContain('Point hebdo')

    // Left untreated, the point and its message follow to the next meeting of the series.
    const following = (
      await lea
        .post(`/api/projects/${project.id}/meetings/${next}/next`)
        .send({ startsAt: inDays(16), endsAt: null, cadence: 'biweekly' })
        .expect(201)
    ).body.id as string
    expect((await meeting(following)).agenda[0].source.channelName).toBe('proj-vincennes')
  })

  it('says to plan a meeting when there is none', async () => {
    expect(await chooseAgenda()).toContain('Aucune réunion à venir')
  })

  it('adds nothing to a meeting over in the meantime', async () => {
    const id = await plan('Point hebdo', inDays(2))
    await chooseAgenda()
    await lea
      .post(`/api/projects/${project.id}/meetings/${id}/status`)
      .send({ status: 'done' })
      .expect(204)
    expect(await keepPoint(id)).toMatchObject({ response_action: 'errors' })
    expect((await meeting(id)).agenda).toEqual([])
  })
})
