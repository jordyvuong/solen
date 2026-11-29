import type { Agent } from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { ADMIN, addMember, createTestApp, setUp, signIn } from './harness'

const t = createTestApp()
afterAll(() => t.close())

const LEA = { name: 'Léa Martin', email: 'lea@dupont.example', password: 'lea long secret' }
const TOM = { name: 'Thomas Roux', email: 'tom@dupont.example', password: 'tom long secret' }

let ids: { admin: string; lea: string; tom: string }
let admin: Agent
let lea: Agent

beforeEach(async () => {
  await t.reset()
  await setUp(t)
  const lea_ = await addMember(t, LEA)
  const tom_ = await addMember(t, TOM)
  admin = await signIn(t, ADMIN.email, ADMIN.password)
  lea = await signIn(t, LEA.email, LEA.password)
  ids = { admin: (await admin.get('/api/me')).body.user.id, lea: lea_, tom: tom_ }
  t.emails.length = 0
  t.published.length = 0
})

const actions = async () => (await t.auditLog()).map((entry) => entry.action)

/** Léa manages a project with Thomas on its team, owner of a phase, and two tasks of his. */
async function leasProject() {
  const project = (
    await lea
      .post('/api/projects')
      .send({
        name: 'Refonte du site web',
        phases: [{ name: 'Cadrage', ownerId: ids.lea }],
        members: [{ userId: ids.tom, role: 'contributor' }],
      })
      .expect(201)
  ).body as { id: string; phases: { id: string }[] }
  const task = async (title: string, status: string) =>
    (
      await lea
        .post(`/api/projects/${project.id}/tasks`)
        .send({ title, assigneeId: ids.lea, status })
        .expect(201)
    ).body as { id: string }
  return { project, open: await task('Maquette', 'todo'), done: await task('Brief', 'done') }
}

describe('the members page', () => {
  it('lists the members and pending invitations, for admins only', async () => {
    await admin
      .post('/api/members/invitations')
      .send({ invitations: [{ email: 'paul@dupont.example', role: 'executive' }] })
      .expect(200)
    const { body } = await admin.get('/api/members').expect(200)
    expect(body.members.map((m: { name: string; role: string }) => [m.name, m.role])).toEqual([
      [ADMIN.name, 'admin'],
      [LEA.name, 'member'],
      [TOM.name, 'member'],
    ])
    expect(body.invitations).toMatchObject([
      { email: 'paul@dupont.example', role: 'executive', inviterName: ADMIN.name },
    ])
    await lea.get('/api/members').expect(403)
    await lea
      .post('/api/members/invitations')
      .send({ invitations: [{ email: 'x@dupont.example', role: 'member' }] })
      .expect(403)
  })
})

describe('inviting', () => {
  it('invites several people at once, each with their role', async () => {
    const { body } = await admin
      .post('/api/members/invitations')
      .send({
        invitations: [
          { email: 'Paul@dupont.example', role: 'executive' },
          { email: 'ines@dupont.example', role: 'admin' },
          { email: LEA.email, role: 'member' },
        ],
      })
      .expect(200)
    expect(body.results).toEqual([
      { email: 'paul@dupont.example' },
      { email: 'ines@dupont.example' },
      { email: LEA.email, error: 'already_member' },
    ])
    expect(t.emails.map((mail) => mail.to)).toEqual(['paul@dupont.example', 'ines@dupont.example'])
    const invited = (await t.auditLog()).filter((entry) => entry.action === 'member.invited')
    expect(invited.slice(-2).map((entry) => entry.metadata.role)).toEqual(['executive', 'admin'])
    expect(t.published).toContainEqual(
      expect.objectContaining({ message: { type: 'members.changed' } }),
    )
  })

  it('sends a fresh invitation to someone invited again, and cancels the first', async () => {
    const invite = () =>
      admin
        .post('/api/members/invitations')
        .send({ invitations: [{ email: 'paul@dupont.example', role: 'member' }] })
        .expect(200)
    await invite()
    await invite()
    const { body } = await admin.get('/api/members').expect(200)
    expect(body.invitations).toHaveLength(1)
    expect(t.emails).toHaveLength(2)
  })

  it('cancels an invitation: its link stops working', async () => {
    await admin
      .post('/api/members/invitations')
      .send({ invitations: [{ email: 'paul@dupont.example', role: 'member' }] })
      .expect(200)
    const [invitation] = (await admin.get('/api/members')).body.invitations
    await admin.delete(`/api/members/invitations/${invitation.id}`).expect(204)
    await t.agent().get(`/api/invitations/${invitation.id}`).expect(404)
    expect((await admin.get('/api/members')).body.invitations).toEqual([])
    expect(await actions()).toContain('member.invitation_cancelled')
    await admin.delete(`/api/members/invitations/${invitation.id}`).expect(404)
  })
})

describe('changing a role', () => {
  it('changes another member’s role and logs it', async () => {
    await admin.patch(`/api/members/${ids.lea}`).send({ role: 'executive' }).expect(200)
    expect((await lea.get('/api/me')).body.role).toBe('executive')
    const entry = (await t.auditLog()).findLast((e) => e.action === 'member.role_changed')
    expect(entry?.metadata).toMatchObject({ before: 'member', after: 'executive' })
  })

  it('leaves one’s own role to another admin', async () => {
    await admin
      .patch(`/api/members/${ids.admin}`)
      .send({ role: 'member' })
      .expect(409, { error: 'cannot_change_own_role' })
  })

  it('answers 404 for someone outside the organization', async () => {
    await admin.patch('/api/members/nobody').send({ role: 'member' }).expect(404)
  })

  it('goes through Ariane only: Better Auth’s own endpoints are closed', async () => {
    for (const path of ['update-member-role', 'remove-member', 'leave']) {
      await admin.post(`/api/auth/organization/${path}`).send({}).expect(404)
    }
  })
})

describe('removing a member', () => {
  it('needs a new manager for the projects only they manage', async () => {
    const { project } = await leasProject()
    const { body } = await admin.get(`/api/members/${ids.lea}/removal`).expect(200)
    expect(body).toMatchObject({
      refusal: null,
      handOvers: [{ id: project.id, name: 'Refonte du site web', inTrash: false }],
      openTasks: 1,
    })
    await admin
      .delete(`/api/members/${ids.lea}`)
      .send({})
      .expect(409, { error: 'successor_required' })
    await admin
      .delete(`/api/members/${ids.lea}`)
      .send({ successors: { [project.id]: ids.lea } })
      .expect(409, { error: 'invalid_successor' })
  })

  it('hands the project over, frees what they held and ends their sessions', async () => {
    const { project, open, done } = await leasProject()
    await admin
      .delete(`/api/members/${ids.lea}`)
      .send({ successors: { [project.id]: ids.tom } })
      .expect(204)

    const detail = (await admin.get(`/api/projects/${project.id}`).expect(200)).body
    expect(detail.members).toEqual([
      expect.objectContaining({ userId: ids.tom, role: 'project_manager' }),
    ])
    expect(detail.phases[0].ownerId).toBeNull()
    const tasks = (await admin.get(`/api/projects/${project.id}/tasks`).expect(200)).body.tasks as {
      id: string
      assigneeId: string | null
    }[]
    expect(tasks.find((task) => task.id === open.id)?.assigneeId).toBeNull()
    expect(tasks.find((task) => task.id === done.id)?.assigneeId).toBe(ids.lea)

    expect((await admin.get('/api/members')).body.members).toHaveLength(2)
    await lea.get('/api/me').expect(401)
    expect(await actions()).toEqual(
      expect.arrayContaining([
        'project.member_role_changed',
        'project.member_removed',
        'member.removed',
      ]),
    )
  })

  it('refuses removing oneself', async () => {
    await admin
      .delete(`/api/members/${ids.admin}`)
      .send({})
      .expect(409, { error: 'cannot_remove_self' })
  })
})
