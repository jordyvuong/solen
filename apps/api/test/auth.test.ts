import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { ADMIN, createTestApp, setUp, signIn } from './harness'

const t = createTestApp()
beforeEach(() => t.reset())
afterAll(() => t.close())

/** Invites `email` as the admin and returns the invitation id from the captured email. */
async function invite(email: string, role: 'member' | 'executive' | 'admin' = 'member') {
  const admin = await signIn(t, ADMIN.email, ADMIN.password)
  await admin.post('/api/auth/organization/invite-member').send({ email, role }).expect(200)
  const mail = t.emails.findLast((e) => e.template === 'invitation' && e.to === email)
  if (!mail || mail.template !== 'invitation') throw new Error('no invitation email')
  return mail.data.url.split('/invitation/')[1]!
}

describe('first-run setup', () => {
  it('is required on a fresh install', async () => {
    const res = await t.agent().get('/api/setup').expect(200)
    expect(res.body).toEqual({ needsSetup: true, organizationName: null, providers: [] })
  })

  it('creates the admin and the organization, then signs in', async () => {
    await setUp(t)
    expect((await t.agent().get('/api/setup')).body).toEqual({
      needsSetup: false,
      organizationName: ADMIN.organizationName,
      providers: [],
    })

    const admin = await signIn(t, ADMIN.email, ADMIN.password)
    const me = await admin.get('/api/me').expect(200)
    expect(me.body).toMatchObject({
      user: { name: ADMIN.name, email: ADMIN.email },
      organization: { name: ADMIN.organizationName, slug: 'atelier-dupont-fils', memberCount: 1 },
      role: 'admin',
    })
    expect(me.body.organizations).toHaveLength(1)
    expect(Number.isNaN(Date.parse(me.body.organization.memberSince))).toBe(false)
  })

  it('can only run once, even when two requests race', async () => {
    const [a, b] = await Promise.all([
      t.agent().post('/api/setup').send(ADMIN),
      t
        .agent()
        .post('/api/setup')
        .send({ ...ADMIN, email: 'other@dupont.example' }),
    ])
    expect([a.status, b.status].sort()).toEqual([201, 409])
    await t.agent().post('/api/setup').send(ADMIN).expect(409, { error: 'already_set_up' })
  })

  it('rejects a weak password', async () => {
    await t
      .agent()
      .post('/api/setup')
      .send({ ...ADMIN, password: 'short' })
      .expect(400, { error: 'invalid_body' })
  })
})

describe('sign-in and sessions', () => {
  beforeEach(() => setUp(t))

  it('rejects a wrong password', async () => {
    const res = await t
      .agent()
      .post('/api/auth/sign-in/email')
      .send({ email: ADMIN.email, password: 'wrong password!' })
    expect(res.status).toBe(401)
  })

  it('protects /api/me', async () => {
    await t.agent().get('/api/me').expect(401, { error: 'unauthenticated' })
  })

  it('signs out', async () => {
    const admin = await signIn(t, ADMIN.email, ADMIN.password)
    await admin.post('/api/auth/sign-out').send({}).expect(200)
    await admin.get('/api/me').expect(401)
  })

  it('keeps public sign-up closed', async () => {
    const res = await t
      .agent()
      .post('/api/auth/sign-up/email')
      .send({ email: 'intruder@example.com', password: 'intruder password', name: 'Intruder' })
    expect(res.status).toBeGreaterThanOrEqual(400)
    await t
      .agent()
      .post('/api/auth/sign-in/email')
      .send({ email: 'intruder@example.com', password: 'intruder password' })
      .expect(401)
  })

  it('does not expose account provisioning over HTTP', async () => {
    const res = await t
      .agent()
      .post('/api/auth/provision-user')
      .send({ email: 'intruder@example.com', name: 'Intruder', password: 'intruder password' })
    expect(res.status).toBe(404)
  })

  it('sends a password reset email', async () => {
    await t
      .agent()
      .post('/api/auth/request-password-reset')
      .send({ email: ADMIN.email, redirectTo: '/reset-password' })
      .expect(200)
    await expect.poll(() => t.emails.map((e) => e.template)).toContain('reset-password')
  })
})

describe('invitations', () => {
  beforeEach(() => setUp(t))

  it('lets an invited person create their account with the invited role', async () => {
    const id = await invite('marie@dupont.example', 'executive')

    const info = await t.agent().get(`/api/invitations/${id}`).expect(200)
    expect(info.body).toEqual({
      email: 'marie@dupont.example',
      organizationName: ADMIN.organizationName,
      inviterName: ADMIN.name,
      role: 'executive',
      hasAccount: false,
    })

    await t
      .agent()
      .post(`/api/invitations/${id}/accept`)
      .send({ name: 'Marie Martin', password: 'marie password 1' })
      .expect(201)

    const marie = await signIn(t, 'marie@dupont.example', 'marie password 1')
    const me = await marie.get('/api/me').expect(200)
    expect(me.body).toMatchObject({
      organization: { name: ADMIN.organizationName },
      role: 'executive',
    })

    // The link works once.
    await t.agent().get(`/api/invitations/${id}`).expect(404)
  })

  it('returns 404 for an unknown invitation', async () => {
    await t.agent().get('/api/invitations/nope').expect(404, { error: 'invitation_not_found' })
  })

  it('only lets admins invite', async () => {
    const id = await invite('paul@dupont.example', 'member')
    await t
      .agent()
      .post(`/api/invitations/${id}/accept`)
      .send({ name: 'Paul', password: 'paul password 1' })
      .expect(201)

    const paul = await signIn(t, 'paul@dupont.example', 'paul password 1')
    const res = await paul
      .post('/api/auth/organization/invite-member')
      .send({ email: 'someone@example.com', role: 'member' })
    expect(res.status).toBe(403)
  })
})
