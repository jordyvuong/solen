import { schema } from '@repo/db'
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
