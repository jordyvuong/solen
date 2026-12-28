import { randomUUID } from 'node:crypto'
import { purgeTrashedProjects, schema } from '@repo/db'
import { and, eq } from 'drizzle-orm'
import request, { type Agent } from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../src/app'
import { APP_URL } from './env'
import { ADMIN, addMember, createTestApp, setUp, signIn } from './harness'

const t = createTestApp()
afterAll(() => t.close())

const LEA = { name: 'Léa Martin', email: 'lea@dupont.example', password: 'lea long secret' }
const TOM = { name: 'Thomas Roux', email: 'tom@dupont.example', password: 'tom long secret' }
const EVE = { name: 'Ève Bernard', email: 'eve@dupont.example', password: 'eve long secret' }

let ids: { lea: string; tom: string; eve: string; admin: string }
let lea: Agent
let tom: Agent
let eve: Agent
let admin: Agent

beforeEach(async () => {
  await t.reset()
  await setUp(t)
  ids = {
    lea: await addMember(t, LEA),
    tom: await addMember(t, TOM),
    eve: await addMember(t, EVE, 'executive'),
    admin: '',
  }
  admin = await signIn(t, ADMIN.email, ADMIN.password)
  ids.admin = (await admin.get('/api/me')).body.user.id
  lea = await signIn(t, LEA.email, LEA.password)
  tom = await signIn(t, TOM.email, TOM.password)
  eve = await signIn(t, EVE.email, EVE.password)
  t.published.length = 0
})

/** Léa creates a project with two phases and Thomas as contributor. */
async function createProject(extra: Record<string, unknown> = {}) {
  const res = await lea
    .post('/api/projects')
    .send({
      name: 'Refonte du site web',
      client: 'Agence Martin',
      startDate: '2026-09-02',
      endDate: '2026-12-12',
      phases: [
        { name: 'Cadrage', startDate: '2026-09-02', endDate: '2026-09-13' },
        { name: 'Production', ownerId: ids.tom },
      ],
      members: [{ userId: ids.tom, role: 'contributor' }],
      ...extra,
    })
    .expect(201)
  return res.body as {
    id: string
    phases: { id: string; name: string; position: number; ownerId: string | null }[]
    members: { userId: string; role: string }[]
  }
}

const actions = async () => (await t.auditLog()).map((entry) => entry.action)

describe('creating a project', () => {
  it('makes the creator its manager, with the phases and team given', async () => {
    const project = await createProject()
    expect(project).toMatchObject({
      name: 'Refonte du site web',
      client: 'Agence Martin',
      status: 'draft',
      startDate: '2026-09-02',
      endDate: '2026-12-12',
      modules: [],
      myRole: 'project_manager',
    })
    expect(project.phases.map((p) => [p.position, p.name, p.ownerId])).toEqual([
      [0, 'Cadrage', null],
      [1, 'Production', ids.tom],
    ])
    expect(project.members.map((m) => [m.userId, m.role])).toEqual([
      [ids.lea, 'project_manager'],
      [ids.tom, 'contributor'],
    ])
    expect(await actions()).toContain('project.created')
    expect(t.published).toEqual([
      {
        organizationId: expect.any(String),
        message: { type: 'project.changed', projectId: project.id },
      },
    ])
  })

  it('keeps the named manager when the creator is someone else', async () => {
    const res = await eve
      .post('/api/projects')
      .send({ name: 'Borne salon Lyon', members: [{ userId: ids.lea, role: 'project_manager' }] })
      .expect(201)
    expect(
      res.body.members.map((m: { userId: string; role: string }) => [m.userId, m.role]),
    ).toEqual([
      [ids.lea, 'project_manager'],
      [ids.eve, 'contributor'],
    ])
  })

  it('refuses invalid input', async () => {
    const bad = [
      { name: '' },
      { name: 'Dates', startDate: '2026-03-20', endDate: '2026-01-06' },
      { name: 'Date', startDate: '2026-02-30' },
      {
        name: 'Phase dates',
        phases: [{ name: 'A', startDate: '2026-02-02', endDate: '2026-02-01' }],
      },
      { name: 'Module', modules: ['crm'] },
      {
        name: 'Twice',
        members: [
          { userId: ids.tom, role: 'guest' },
          { userId: ids.tom, role: 'guest' },
        ],
      },
      { name: 'Stranger', members: [{ userId: 'not-a-member', role: 'contributor' }] },
      { name: 'Owner', phases: [{ name: 'A', ownerId: ids.eve }] },
    ]
    for (const body of bad) {
      const res = await lea.post('/api/projects').send(body)
      expect({ body, status: res.status }).toEqual({ body, status: 400 })
    }
  })
})

describe('project list', () => {
  it('counts each project’s validated phases', async () => {
    const { id } = await createProject()
    await createProject({ name: 'Sans phase', phases: [] })
    const listed = async () =>
      ((await lea.get('/api/projects')).body.projects as { id: string; phases: unknown }[]).map(
        (p) => p.phases,
      )
    expect(await listed()).toEqual(
      expect.arrayContaining([
        { total: 2, done: 0 },
        { total: 0, done: 0 },
      ]),
    )
    await t.db
      .update(schema.projectPhase)
      .set({ status: 'done' })
      .where(and(eq(schema.projectPhase.projectId, id), eq(schema.projectPhase.position, 0)))
    expect(await listed()).toContainEqual({ total: 2, done: 1 })
  })
})

describe('project codes', () => {
  it('proposes a free code from the name, and keeps the one given', async () => {
    const first = await createProject()
    const second = await createProject()
    const named = await createProject({
      name: 'Borne salon Lyon',
      code: 'lyo',
      cover: 2,
    })
    expect([first, second, named].map((p) => (p as unknown as { code: string }).code)).toEqual([
      'RSW',
      'RSW2',
      'LYO',
    ])
    expect(named).toMatchObject({ cover: 2 })
  })

  it('refuses a code taken in the organization, or malformed', async () => {
    await createProject({ code: 'LYO' })
    await lea
      .post('/api/projects')
      .send({ name: 'Autre', code: 'LYO' })
      .expect(409, { error: 'code_taken' })
    const other = await createProject({ code: 'NOR' })
    await lea
      .patch(`/api/projects/${other.id}`)
      .send({ code: 'LYO' })
      .expect(409, { error: 'code_taken' })
    for (const code of ['L', '1AB', 'TOOLONGX', 'LY-O']) {
      await lea.post('/api/projects').send({ name: 'Autre', code }).expect(400)
    }
  })
})

describe('undoing a creation', () => {
  it('deletes the project for its author, right after, and logs it', async () => {
    const project = await createProject()
    // Thomas is on the team but did not create it.
    await tom.delete(`/api/projects/${project.id}`).expect(409, { error: 'undo_expired' })
    await lea.delete(`/api/projects/${project.id}`).expect(204)
    await lea.get(`/api/projects/${project.id}`).expect(404)
    expect(await actions()).toContain('project.creation_undone')
    expect(t.published).toContainEqual({
      organizationId: expect.any(String),
      message: { type: 'project.changed', projectId: project.id },
    })
  })

  it('is closed after ten minutes', async () => {
    const project = await createProject()
    await t.db
      .update(schema.project)
      .set({ createdAt: new Date(Date.now() - 11 * 60 * 1000) })
      .where(eq(schema.project.id, project.id))
    await lea.delete(`/api/projects/${project.id}`).expect(409, { error: 'undo_expired' })
  })
})

describe('the trash', () => {
  it('hides a project at once, for its manager or an admin only', async () => {
    const project = await createProject()
    await tom.post(`/api/projects/${project.id}/trash`).expect(403)
    await eve.post(`/api/projects/${project.id}/trash`).expect(403)
    await lea.post(`/api/projects/${project.id}/trash`).expect(204)

    // Gone everywhere: list, page, changes.
    expect((await admin.get('/api/projects')).body.projects).toEqual([])
    await lea.get(`/api/projects/${project.id}`).expect(404)
    await lea.patch(`/api/projects/${project.id}`).send({ name: 'Encore' }).expect(404)
    await lea.post(`/api/projects/${project.id}/trash`).expect(404)
    expect(await actions()).toContain('project.trashed')
    expect(t.published.map((p) => p.message)).toContainEqual({
      type: 'project.changed',
      projectId: project.id,
    })
  })

  it('lists what each one may restore, and restores it', async () => {
    const project = await createProject()
    await lea.post(`/api/projects/${project.id}/trash`).expect(204)

    const listed = (await lea.get('/api/projects/trash')).body.projects
    expect(listed).toMatchObject([
      { id: project.id, name: 'Refonte du site web', code: 'RSW', deletedByName: LEA.name },
    ])
    expect(new Date(listed[0].purgeAt).getTime() - new Date(listed[0].deletedAt).getTime()).toBe(
      30 * 86_400_000,
    )
    expect((await admin.get('/api/projects/trash')).body.projects).toHaveLength(1)
    // Thomas only contributes: nothing to restore.
    expect((await tom.get('/api/projects/trash')).body.projects).toEqual([])
    await tom.post(`/api/projects/${project.id}/restore`).expect(403)

    await lea.post(`/api/projects/${project.id}/restore`).expect(204)
    await lea.get(`/api/projects/${project.id}`).expect(200)
    expect((await lea.get('/api/projects/trash')).body.projects).toEqual([])
    // Only a project in the trash can be restored.
    await lea.post(`/api/projects/${project.id}/restore`).expect(404)
    expect(await actions()).toContain('project.restored')
  })

  it('deletes for good after thirty days, with a trace', async () => {
    const kept = await createProject()
    const old = await createProject()
    await lea.post(`/api/projects/${kept.id}/trash`).expect(204)
    await lea.post(`/api/projects/${old.id}/trash`).expect(204)
    await t.db
      .update(schema.project)
      .set({ deletedAt: new Date(Date.now() - 31 * 86_400_000) })
      .where(eq(schema.project.id, old.id))

    expect(await purgeTrashedProjects(t.db, { storages: t.storages })).toBe(1)
    const left = await t.db.select({ id: schema.project.id }).from(schema.project)
    expect(left.map((row) => row.id)).toEqual([kept.id])
    const purged = (await t.auditLog()).filter((entry) => entry.action === 'project.purged')
    expect(purged).toMatchObject([
      { actor_email: null, metadata: { name: 'Refonte du site web', code: 'RSW2' } },
    ])
    expect(await purgeTrashedProjects(t.db, { storages: t.storages })).toBe(0)
  })
})

describe('the audit log', () => {
  it('rolls the change back when its entry cannot be written', async () => {
    const broken = createApp({
      checks: {},
      auth: {
        auth: t.auth,
        db: t.db,
        audit: async () => {
          throw new Error('audit log unavailable')
        },
      },
    })
    const agent = request.agent(broken).set('Origin', APP_URL)
    await agent.post('/api/auth/sign-in/email').send(LEA).expect(200)
    await agent.post('/api/projects').send({ name: 'Sans trace' }).expect(500)
    expect((await lea.get('/api/projects')).body.projects).toEqual([])
  })
})

describe('who sees a project', () => {
  it('lists it for its team, admins and executives only', async () => {
    const project = await createProject()
    const names = async (agent: Agent) =>
      (await agent.get('/api/projects').expect(200)).body.projects.map((p: { id: string }) => p.id)

    expect(await names(lea)).toEqual([project.id])
    expect(await names(tom)).toEqual([project.id])
    expect(await names(admin)).toEqual([project.id])
    expect(await names(eve)).toEqual([project.id])

    // Removed from the team, Thomas no longer sees it, not even by id.
    await lea.delete(`/api/projects/${project.id}/members/${ids.tom}`).expect(204)
    expect(await names(tom)).toEqual([])
    await tom.get(`/api/projects/${project.id}`).expect(404)
    await eve.get(`/api/projects/${project.id}`).expect(200)
  })

  it('never shows another organization’s project, by list or by id', async () => {
    const otherOrganization = randomUUID()
    await t.db.insert(schema.organization).values({
      id: otherOrganization,
      name: 'Autre agence',
      slug: 'autre-agence',
      createdAt: new Date(),
    })
    const [foreign] = await t.db
      .insert(schema.project)
      .values({ organizationId: otherOrganization, name: 'Secret', code: 'SEC' })
      .returning()
    if (!foreign) throw new Error('insert failed')

    expect((await admin.get('/api/projects')).body.projects).toEqual([])
    for (const [method, path] of [
      ['get', `/api/projects/${foreign.id}`],
      ['patch', `/api/projects/${foreign.id}`],
      ['post', `/api/projects/${foreign.id}/phases`],
      ['post', `/api/projects/${foreign.id}/members`],
    ] as const) {
      const res = await admin[method](path).send({ name: 'Pris', userId: ids.tom, role: 'guest' })
      expect({ path, method, status: res.status }).toEqual({ path, method, status: 404 })
    }
  })

  it('answers 404 to a malformed id', async () => {
    await admin.get('/api/projects/not-a-uuid').expect(404)
  })
})

describe('editing a project', () => {
  it('is for its manager and admins, not contributors or executives', async () => {
    const project = await createProject()
    const path = `/api/projects/${project.id}`

    await tom.patch(path).send({ name: 'Renommé' }).expect(403)
    await eve.patch(path).send({ name: 'Renommé' }).expect(403)
    await lea
      .patch(path)
      .send({ name: 'Site web', modules: ['budget', 'budget'] })
      .expect(200)
    const res = await admin.patch(path).send({ client: '  ' }).expect(200)
    expect(res.body).toMatchObject({ name: 'Site web', client: null, modules: ['budget'] })

    const updated = (await t.auditLog()).filter((e) => e.action === 'project.updated')
    expect(updated.map((e) => e.metadata)).toEqual([
      {
        before: { name: 'Refonte du site web', modules: [] },
        after: { name: 'Site web', modules: ['budget'] },
      },
      { before: { client: 'Agence Martin' }, after: { client: null } },
    ])
  })

  it('checks dates against the stored ones', async () => {
    const project = await createProject()
    await lea.patch(`/api/projects/${project.id}`).send({ endDate: '2026-01-01' }).expect(400)
  })

  it('freezes a closed project', async () => {
    const project = await createProject()
    await t.db.update(schema.project).set({ status: 'closed' })
    await lea.patch(`/api/projects/${project.id}`).send({ name: 'Encore' }).expect(409)
    await lea.get(`/api/projects/${project.id}`).expect(200)
  })
})

describe('phases', () => {
  it('are added at the end, reordered and deleted without gaps', async () => {
    const project = await createProject()
    const base = `/api/projects/${project.id}/phases`
    const added = (await lea.post(base).send({ name: 'Livraison' }).expect(201)).body
    expect(added.position).toBe(2)

    const [cadrage, production] = project.phases
    if (!cadrage || !production) throw new Error('missing phases')
    await lea
      .put(`${base}/order`)
      .send({ ids: [added.id, cadrage.id] })
      .expect(400)
    await lea
      .put(`${base}/order`)
      .send({ ids: [added.id, cadrage.id, production.id] })
      .expect(204)
    await lea.delete(`${base}/${cadrage.id}`).expect(204)

    const phases = (await lea.get(`/api/projects/${project.id}`)).body.phases
    expect(phases.map((p: { name: string; position: number }) => [p.position, p.name])).toEqual([
      [0, 'Livraison'],
      [1, 'Production'],
    ])
    expect(await actions()).toContain('phase.deleted')
  })

  it('take an owner from the team only, and are edited by the manager only', async () => {
    const project = await createProject()
    const phase = project.phases[0]
    if (!phase) throw new Error('missing phase')
    const path = `/api/projects/${project.id}/phases/${phase.id}`
    await lea.patch(path).send({ ownerId: ids.eve }).expect(400)
    await lea.patch(path).send({ ownerId: ids.tom, endDate: '2026-09-20' }).expect(200)
    await lea.patch(path).send({ startDate: '2026-09-21' }).expect(400)
    await tom.patch(path).send({ name: 'Mien' }).expect(403)
    await tom.delete(path).expect(403)
  })
})

describe('the team', () => {
  it('always keeps a project manager', async () => {
    const project = await createProject()
    const base = `/api/projects/${project.id}/members`
    await lea.delete(`${base}/${ids.lea}`).expect(409)
    await lea.patch(`${base}/${ids.lea}`).send({ role: 'contributor' }).expect(409)

    await lea.patch(`${base}/${ids.tom}`).send({ role: 'project_manager' }).expect(200)
    await lea.patch(`${base}/${ids.lea}`).send({ role: 'approver' }).expect(200)
    // Léa is no longer the manager: she can no longer change the team.
    await lea.delete(`${base}/${ids.tom}`).expect(403)
  })

  it('takes organization members only, once', async () => {
    const project = await createProject()
    const base = `/api/projects/${project.id}/members`
    await lea.post(base).send({ userId: 'nobody', role: 'guest' }).expect(400)
    await lea.post(base).send({ userId: ids.eve, role: 'approver' }).expect(201)
    await lea.post(base).send({ userId: ids.eve, role: 'guest' }).expect(409)
    await tom.post(base).send({ userId: ids.admin, role: 'guest' }).expect(403)
  })

  it('frees the phases of someone who leaves, and logs each change', async () => {
    const project = await createProject()
    await lea
      .post(`/api/projects/${project.id}/members`)
      .send({ userId: ids.eve, role: 'approver' })
    await lea.patch(`/api/projects/${project.id}/members/${ids.eve}`).send({ role: 'guest' })
    await lea.delete(`/api/projects/${project.id}/members/${ids.tom}`).expect(204)

    const phases = (await lea.get(`/api/projects/${project.id}`)).body.phases
    expect(phases.map((p: { ownerId: string | null }) => p.ownerId)).toEqual([null, null])
    const log = (await t.auditLog()).filter((e) => e.action.startsWith('project.member'))
    expect(log.map((e) => [e.action, e.metadata])).toEqual([
      ['project.member_added', { userId: ids.eve, role: 'approver' }],
      ['project.member_role_changed', { userId: ids.eve, before: 'approver', after: 'guest' }],
      ['project.member_removed', { userId: ids.tom, role: 'contributor' }],
    ])
  })
})
