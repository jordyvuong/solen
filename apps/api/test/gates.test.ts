import type { Agent } from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { ADMIN, addMember, createTestApp, setUp, signIn } from './harness'

const t = createTestApp()
afterAll(() => t.close())

const LEA = { name: 'Léa Martin', email: 'lea@dupont.example', password: 'lea long secret' }
const TOM = { name: 'Thomas Roux', email: 'tom@dupont.example', password: 'tom long secret' }
const EVE = { name: 'Ève Bernard', email: 'eve@dupont.example', password: 'eve long secret' }
const GIL = { name: 'Gil Martin', email: 'gil@dupont.example', password: 'gil long secret' }

let ids: { lea: string; tom: string; eve: string }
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
  }
  lea = await signIn(t, LEA.email, LEA.password)
  tom = await signIn(t, TOM.email, TOM.password)
  eve = await signIn(t, EVE.email, EVE.password)
  admin = await signIn(t, ADMIN.email, ADMIN.password)
})

interface Detail {
  id: string
  status: string
  launchApproval: boolean
  phases: {
    id: string
    name: string
    status: string
    startedAt: string | null
    completedAt: string | null
    approverIds: string[]
    criteria: { id: string; label: string; status: string; evidenceUrl: string | null }[]
  }[]
  gates: {
    id: string
    kind: string
    status: string
    validations: { approverId: string; decision: string }[]
  }[]
  reservations: { phaseId: string | null; label: string }[]
}

const detail = async (agent: Agent, id: string) =>
  (await agent.get(`/api/projects/${id}`).expect(200)).body as Detail

const actions = async () => (await t.auditLog()).map((entry) => entry.action)

/** Léa manages a project of three phases; Thomas validates. */
async function createProject() {
  const res = await lea
    .post('/api/projects')
    .send({
      name: 'Refonte du site web',
      phases: [{ name: 'Cadrage' }, { name: 'Production' }, { name: 'Livraison' }],
      members: [{ userId: ids.tom, role: 'approver' }],
    })
    .expect(201)
  return res.body as Detail
}

/** Started by its manager (no launch approval by default): the first phase is open. */
async function startedProject() {
  const project = await createProject()
  await lea.post(`/api/projects/${project.id}/start`).expect(204)
  return detail(lea, project.id)
}

/** The organization asks the direction to approve each launch. */
const askLaunchApproval = (on = true) =>
  admin.patch('/api/organization/validations').send({ launchApproval: on }).expect(200)

async function addCriterion(projectId: string, phaseId: string, label: string) {
  return (
    await lea
      .post(`/api/projects/${projectId}/phases/${phaseId}/criteria`)
      .send({ label })
      .expect(201)
  ).body as { id: string }
}

describe('the launch', () => {
  it('is the manager’s call by default: the project starts from the draft', async () => {
    const project = await createProject()
    expect(project).toMatchObject({ status: 'draft', launchApproval: false })
    await lea.post(`/api/projects/${project.id}/gates`).send({}).expect(409, {
      error: 'no_gate_to_request',
    })
    await tom.post(`/api/projects/${project.id}/start`).expect(403)
    await lea.post(`/api/projects/${project.id}/start`).expect(204)
    expect((await detail(lea, project.id)).status).toBe('in_progress')
    const entry = (await t.auditLog()).find((e) => e.action === 'project.started')
    expect(entry?.metadata).toEqual({ launchApproved: false })
  })

  it('is set by an admin only, and traced', async () => {
    await lea.patch('/api/organization/validations').send({ launchApproval: true }).expect(403)
    expect((await admin.get('/api/organization/validations')).body).toEqual({
      launchApproval: false,
    })
    await askLaunchApproval()
    expect((await admin.get('/api/organization/validations')).body).toEqual({
      launchApproval: true,
    })
    expect(await actions()).toContain('organization.validations_updated')
  })

  it('is approved by one member of the direction when asked, then the project starts', async () => {
    await askLaunchApproval()
    const project = await createProject()
    expect(project.launchApproval).toBe(true)
    // Nothing to start before the launch is approved.
    await lea.post(`/api/projects/${project.id}/start`).expect(409, { error: 'not_approved' })

    t.emails.length = 0
    const gate = (
      await lea
        .post(`/api/projects/${project.id}/gates`)
        .send({ message: 'Prêt à démarrer' })
        .expect(201)
    ).body
    expect(gate).toMatchObject({ kind: 'launch', status: 'pending', message: 'Prêt à démarrer' })
    // The direction and the admin are told.
    expect(t.emails.map((e) => [e.template, e.to]).sort()).toEqual([
      ['gate-requested', ADMIN.email],
      ['gate-requested', EVE.email],
    ])

    // The manager and the team do not decide a launch.
    for (const agent of [lea, tom]) {
      await agent
        .post(`/api/projects/${project.id}/gates/${gate.id}/decisions`)
        .send({ decision: 'approve' })
        .expect(403)
    }
    await eve
      .post(`/api/projects/${project.id}/gates/${gate.id}/decisions`)
      .send({ decision: 'approve' })
      .expect(200, { status: 'approved' })
    expect((await detail(lea, project.id)).status).toBe('approved')
    expect(t.emails.at(-1)).toMatchObject({ template: 'gate-decided', to: LEA.email })

    await lea.post(`/api/projects/${project.id}/start`).expect(204)
    const started = await detail(lea, project.id)
    expect(started.status).toBe('in_progress')
    expect(started.phases.map((p) => p.status)).toEqual(['in_progress', 'upcoming', 'upcoming'])
    expect(started.phases[0]?.startedAt).not.toBeNull()
    expect(await actions()).toEqual(
      expect.arrayContaining([
        'gate.requested',
        'validation.approved',
        'gate.decided',
        'project.started',
      ]),
    )
  })

  it('keeps one pending request at a time, which the manager can withdraw', async () => {
    await askLaunchApproval()
    const project = await createProject()
    const gate = (await lea.post(`/api/projects/${project.id}/gates`).send({}).expect(201)).body
    await lea
      .post(`/api/projects/${project.id}/gates`)
      .send({})
      .expect(409, { error: 'gate_pending' })
    await tom.post(`/api/projects/${project.id}/gates/${gate.id}/cancel`).expect(403)
    await lea.post(`/api/projects/${project.id}/gates/${gate.id}/cancel`).expect(204)
    await lea.post(`/api/projects/${project.id}/gates`).send({}).expect(201)

    // The setting turned off meanwhile: the request is withdrawn before starting.
    await askLaunchApproval(false)
    await lea.post(`/api/projects/${project.id}/start`).expect(409, { error: 'gate_pending' })
  })
})

describe('a phase gate', () => {
  it('needs criteria, takes approvers among those who validate, and freezes the phase', async () => {
    const project = await startedProject()
    const phase = project.phases[0]!
    await lea
      .post(`/api/projects/${project.id}/gates`)
      .send({})
      .expect(409, { error: 'no_criteria' })

    // Thomas validates; Ève is not on the team; a contributor cannot.
    await lea
      .put(`/api/projects/${project.id}/phases/${phase.id}/approvers`)
      .send({ userIds: [ids.eve] })
      .expect(400, { error: 'approver_not_eligible' })
    await lea
      .put(`/api/projects/${project.id}/phases/${phase.id}/approvers`)
      .send({ userIds: [ids.tom] })
      .expect(200)
    const criterion = await addCriterion(project.id, phase.id, 'Maquettes validées')

    t.emails.length = 0
    await lea.post(`/api/projects/${project.id}/gates`).send({}).expect(201)
    expect(t.emails).toMatchObject([{ template: 'gate-requested', to: TOM.email }])
    expect((await detail(lea, project.id)).phases[0]?.status).toBe('in_review')

    // Frozen while in review.
    await lea
      .post(`/api/projects/${project.id}/phases/${phase.id}/criteria`)
      .send({ label: 'Encore' })
      .expect(409, { error: 'phase_locked' })
    await lea
      .delete(`/api/projects/${project.id}/phases/${phase.id}/criteria/${criterion.id}`)
      .expect(409, { error: 'phase_locked' })
    await lea
      .put(`/api/projects/${project.id}/phases/${phase.id}/approvers`)
      .send({ userIds: [] })
      .expect(409, { error: 'phase_locked' })
    await lea.delete(`/api/projects/${project.id}/phases/${phase.id}`).expect(409, {
      error: 'phase_locked',
    })
  })

  it('closes on proof: criteria checked or waived by the approver, reservations carried on', async () => {
    const project = await startedProject()
    const [first, second] = project.phases
    await lea
      .put(`/api/projects/${project.id}/phases/${first!.id}/approvers`)
      .send({ userIds: [ids.tom] })
      .expect(200)
    const mockups = await addCriterion(project.id, first!.id, 'Maquettes validées')
    const specs = await addCriterion(project.id, first!.id, 'Cahier des charges signé')
    const gate = (await lea.post(`/api/projects/${project.id}/gates`).send({}).expect(201)).body
    const decide = (agent: Agent, body: object) =>
      agent.post(`/api/projects/${project.id}/gates/${gate.id}/decisions`).send(body)

    // Not designated: the manager does not decide.
    await decide(lea, { decision: 'approve' }).expect(403)
    // Blocked while a criterion is neither checked nor waived.
    const blocked = await decide(tom, { decision: 'approve' }).expect(409)
    expect(blocked.body).toMatchObject({ error: 'gate_blocked' })
    expect(blocked.body.blockers).toHaveLength(2)

    await lea
      .post(`/api/projects/${project.id}/phases/${first!.id}/criteria/${mockups.id}/check`)
      .send({ evidenceUrl: 'https://figma.example/maquettes' })
      .expect(200)
    // Only an approver waives, with a reason.
    await lea
      .post(`/api/projects/${project.id}/phases/${first!.id}/criteria/${specs.id}/waive`)
      .send({ reason: 'Signé à l’oral' })
      .expect(403)
    await tom
      .post(`/api/projects/${project.id}/phases/${first!.id}/criteria/${specs.id}/waive`)
      .send({ reason: 'Validé en réunion, signature à venir' })
      .expect(200)

    await decide(tom, { decision: 'approve_with_reservations' }).expect(400, {
      error: 'reservations_required',
    })
    t.emails.length = 0
    await decide(tom, {
      decision: 'approve_with_reservations',
      reservations: ['Signer le cahier des charges'],
    }).expect(200, { status: 'approved_with_reservations' })
    await decide(tom, { decision: 'approve' }).expect(409, { error: 'gate_not_pending' })

    const after = await detail(lea, project.id)
    expect(after.phases.map((p) => p.status)).toEqual(['done', 'in_progress', 'upcoming'])
    expect(after.phases[0]?.completedAt).not.toBeNull()
    expect(after.phases[0]?.criteria.map((c) => c.status)).toEqual(['checked', 'waived'])
    expect(after.reservations).toEqual([
      expect.objectContaining({ phaseId: second!.id, label: 'Signer le cahier des charges' }),
    ])
    expect(t.emails).toMatchObject([
      { template: 'gate-decided', to: LEA.email, data: { outcome: 'approved_with_reservations' } },
    ])
    expect(await actions()).toEqual(
      expect.arrayContaining(['criterion.waived', 'validation.approved_with_reservations']),
    )
  })

  it('goes back in progress on a refusal, which needs a comment', async () => {
    const project = await startedProject()
    const phase = project.phases[0]!
    await lea
      .put(`/api/projects/${project.id}/phases/${phase.id}/approvers`)
      .send({ userIds: [ids.tom] })
      .expect(200)
    await addCriterion(project.id, phase.id, 'Maquettes validées')
    const gate = (await lea.post(`/api/projects/${project.id}/gates`).send({}).expect(201)).body
    const decide = (body: object) =>
      tom.post(`/api/projects/${project.id}/gates/${gate.id}/decisions`).send(body)

    await decide({ decision: 'reject' }).expect(400, { error: 'comment_required' })
    await decide({ decision: 'reject', comment: 'Il manque la version mobile' }).expect(200, {
      status: 'rejected',
    })
    expect((await detail(lea, project.id)).phases[0]?.status).toBe('in_progress')
    expect(await actions()).toContain('validation.rejected')
  })

  it('is validated directly by the manager when no one else decides, traced as such', async () => {
    const project = await startedProject()
    const phase = project.phases[0]!
    const mockups = await addCriterion(project.id, phase.id, 'Maquettes validées')
    const specs = await addCriterion(project.id, phase.id, 'Cahier des charges signé')
    await tom
      .post(`/api/projects/${project.id}/phases/${phase.id}/criteria/${mockups.id}/check`)
      .send({})
      .expect(200)
    // No one else to decide: no asking oneself for permission.
    await lea.post(`/api/projects/${project.id}/gates`).send({}).expect(409, {
      error: 'validate_directly',
    })
    // Only the one who would decide alone validates directly.
    await tom.post(`/api/projects/${project.id}/gates`).send({ decision: 'approve' }).expect(403)
    // Still on proof: the manager lifts what will not be checked, then validates.
    const blocked = await lea
      .post(`/api/projects/${project.id}/gates`)
      .send({ decision: 'approve' })
      .expect(409)
    expect(blocked.body).toMatchObject({ error: 'gate_blocked' })
    await lea
      .post(`/api/projects/${project.id}/phases/${phase.id}/criteria/${specs.id}/waive`)
      .send({ reason: 'Signé à l’oral' })
      .expect(200)
    t.emails.length = 0
    const gate = (
      await lea
        .post(`/api/projects/${project.id}/gates`)
        .send({ decision: 'approve', message: 'Tout est prêt' })
        .expect(201)
    ).body
    expect(gate).toMatchObject({ kind: 'phase', status: 'approved' })
    expect((await detail(lea, project.id)).phases.map((p) => p.status)).toEqual([
      'done',
      'in_progress',
      'upcoming',
    ])
    expect(t.emails).toEqual([])
    const entry = (await t.auditLog()).find(
      (e) => e.action === 'validation.approved' && e.metadata.kind === 'phase',
    )
    expect(entry?.metadata).toMatchObject({ selfValidation: true, comment: 'Tout est prêt' })
  })

  it('is asked by the team, decided by someone else than its requester', async () => {
    const gil = await addMember(t, GIL)
    const agentGil = await signIn(t, GIL.email, GIL.password)
    const project = await startedProject()
    const phase = project.phases[0]!
    await lea
      .post(`/api/projects/${project.id}/members`)
      .send({ userId: gil, role: 'contributor' })
      .expect(201)
    await addCriterion(project.id, phase.id, 'Maquettes validées')

    // A contributor asks; without approvers, the manager decides (not a self-validation).
    t.emails.length = 0
    const asked = (await agentGil.post(`/api/projects/${project.id}/gates`).send({}).expect(201))
      .body
    expect(t.emails).toMatchObject([{ template: 'gate-requested', to: LEA.email }])
    // Its requester withdraws it.
    await agentGil.post(`/api/projects/${project.id}/gates/${asked.id}/cancel`).expect(204)

    // The manager asks while approving the phase with Thomas: Thomas alone decides.
    await lea
      .put(`/api/projects/${project.id}/phases/${phase.id}/approvers`)
      .send({ userIds: [ids.lea, ids.tom] })
      .expect(200)
    const gate = (await lea.post(`/api/projects/${project.id}/gates`).send({}).expect(201)).body
    const check = (await lea.get(`/api/projects/${project.id}`)).body.phases[0].criteria[0]
    await tom
      .post(`/api/projects/${project.id}/phases/${phase.id}/criteria/${check.id}/waive`)
      .send({ reason: 'Validées par téléphone' })
      .expect(200)
    await lea
      .post(`/api/projects/${project.id}/gates/${gate.id}/decisions`)
      .send({ decision: 'approve' })
      .expect(403)
    await tom
      .post(`/api/projects/${project.id}/gates/${gate.id}/decisions`)
      .send({ decision: 'approve' })
      .expect(200, { status: 'approved' })
  })
})

describe('the end of a project', () => {
  it('goes to acceptance after the last phase, then the manager closes it', async () => {
    const project = await startedProject()
    for (const phase of project.phases) {
      const criterion = await addCriterion(project.id, phase.id, `Livrables de ${phase.name}`)
      await lea
        .post(`/api/projects/${project.id}/phases/${phase.id}/criteria/${criterion.id}/check`)
        .send({})
        .expect(200)
      // No approver on the phases: the manager validates each directly.
      await lea.post(`/api/projects/${project.id}/gates`).send({ decision: 'approve' }).expect(201)
    }
    expect((await detail(lea, project.id)).status).toBe('acceptance')
    await lea.post(`/api/projects/${project.id}/close`).expect(409, { error: 'not_accepted' })

    // The acceptance is the project's approvers': Thomas.
    const gate = (await lea.post(`/api/projects/${project.id}/gates`).send({}).expect(201)).body
    expect(gate.kind).toBe('acceptance')
    await lea
      .post(`/api/projects/${project.id}/gates/${gate.id}/decisions`)
      .send({ decision: 'approve' })
      .expect(403)
    await tom
      .post(`/api/projects/${project.id}/gates/${gate.id}/decisions`)
      .send({ decision: 'approve' })
      .expect(200, { status: 'approved' })
    await lea.post(`/api/projects/${project.id}/gates`).send({}).expect(409, {
      error: 'already_accepted',
    })

    await tom.post(`/api/projects/${project.id}/close`).expect(403)
    await lea.post(`/api/projects/${project.id}/close`).expect(204)
    expect((await detail(lea, project.id)).status).toBe('closed')
    // Archived: read-only.
    await lea.patch(`/api/projects/${project.id}`).send({ name: 'Encore' }).expect(409)
    expect(await actions()).toContain('project.closed')
  })
})

describe('what awaits a decision', () => {
  it('lists the requests each one decides, until they have decided', async () => {
    const project = await startedProject()
    const phase = project.phases[0]!
    await lea
      .put(`/api/projects/${project.id}/phases/${phase.id}/approvers`)
      .send({ userIds: [ids.tom] })
      .expect(200)
    const criterion = await addCriterion(project.id, phase.id, 'Maquettes validées')
    const gate = (await lea.post(`/api/projects/${project.id}/gates`).send({}).expect(201)).body

    const awaiting = (await tom.get('/api/projects/awaiting').expect(200)).body.gates
    expect(awaiting).toMatchObject([
      {
        id: gate.id,
        kind: 'phase',
        projectId: project.id,
        projectName: 'Refonte du site web',
        phaseName: 'Cadrage',
        nextPhaseName: 'Production',
        requesterName: LEA.name,
        criteria: { total: 1, done: 0 },
      },
    ])
    // Léa asked, Ève watches: neither decides this one.
    expect((await lea.get('/api/projects/awaiting')).body.gates).toEqual([])
    expect((await eve.get('/api/projects/awaiting')).body.gates).toEqual([])

    await lea
      .post(`/api/projects/${project.id}/phases/${phase.id}/criteria/${criterion.id}/check`)
      .send({})
      .expect(200)
    await tom
      .post(`/api/projects/${project.id}/gates/${gate.id}/decisions`)
      .send({ decision: 'approve' })
      .expect(200)
    expect((await tom.get('/api/projects/awaiting')).body.gates).toEqual([])
  })

  it('shows a launch to the direction', async () => {
    await askLaunchApproval()
    const project = await createProject()
    await lea.post(`/api/projects/${project.id}/gates`).send({}).expect(201)
    expect((await eve.get('/api/projects/awaiting')).body.gates).toMatchObject([
      { kind: 'launch', projectId: project.id, phaseName: null },
    ])
  })
})

describe('creating a project with its gates', () => {
  it('takes each phase’s criteria and approvers from the creation screen', async () => {
    const res = await lea
      .post('/api/projects')
      .send({
        name: 'Refonte du site web',
        phases: [
          {
            name: 'Cadrage',
            criteria: ['Maquettes validées', 'Devis signé'],
            approverIds: [ids.tom],
          },
          { name: 'Production' },
        ],
        members: [{ userId: ids.tom, role: 'approver' }],
      })
      .expect(201)
    const project = res.body as Detail
    expect(project.phases[0]?.criteria.map((c) => [c.label, c.status])).toEqual([
      ['Maquettes validées', 'unchecked'],
      ['Devis signé', 'unchecked'],
    ])
    expect(project.phases[0]?.approverIds).toEqual([ids.tom])
    expect(project.phases[1]?.criteria).toEqual([])
  })

  it('refuses an approver who does not validate', async () => {
    await lea
      .post('/api/projects')
      .send({
        name: 'Refonte du site web',
        phases: [{ name: 'Cadrage', approverIds: [ids.tom] }],
        members: [{ userId: ids.tom, role: 'contributor' }],
      })
      .expect(400, { error: 'approver_not_eligible' })
  })
})

describe('phases of a running project', () => {
  it('keep their history: started ones stay in place and cannot be deleted', async () => {
    const project = await startedProject()
    const [first, second, third] = project.phases.map((p) => p.id)
    await lea.delete(`/api/projects/${project.id}/phases/${first}`).expect(409, {
      error: 'phase_locked',
    })
    await lea
      .put(`/api/projects/${project.id}/phases/order`)
      .send({ ids: [second, first, third] })
      .expect(400, { error: 'invalid_order' })
    await lea
      .put(`/api/projects/${project.id}/phases/order`)
      .send({ ids: [first, third, second] })
      .expect(204)
  })

  it('lose an approver who leaves the team or stops validating', async () => {
    const project = await startedProject()
    const phase = project.phases[1]!
    await lea
      .put(`/api/projects/${project.id}/phases/${phase.id}/approvers`)
      .send({ userIds: [ids.tom] })
      .expect(200)
    await lea
      .patch(`/api/projects/${project.id}/members/${ids.tom}`)
      .send({ role: 'contributor' })
      .expect(200)
    expect((await detail(lea, project.id)).phases[1]?.approverIds).toEqual([])
  })
})
