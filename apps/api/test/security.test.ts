import { schema } from '@repo/db'
import { eq } from 'drizzle-orm'
import type { Agent } from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { canJoinWithProvider, joinOnFirstSignIn } from '../src/auth/membership'
import { ADMIN, createTestApp, setUp, signIn } from './harness'
import { secretOf, totp } from './totp'

const t = createTestApp()
beforeEach(async () => {
  await t.reset()
  await setUp(t)
})
afterAll(() => t.close())

const MEMBER = { name: 'Marc Petit', email: 'marc@dupont.example', password: 'another long secret' }

async function addMember() {
  const admin = await signIn(t, ADMIN.email, ADMIN.password)
  await admin
    .post('/api/auth/organization/invite-member')
    .send({ email: MEMBER.email, role: 'member' })
    .expect(200)
  const mail = t.emails.findLast((e) => e.template === 'invitation')
  if (mail?.template !== 'invitation') throw new Error('no invitation email')
  const id = mail.data.url.split('/invitation/')[1]
  await t
    .agent()
    .post(`/api/invitations/${id}/accept`)
    .send({ name: MEMBER.name, password: MEMBER.password })
    .expect(201)
}

/** Enables two-factor authentication on a signed-in agent; returns its secret and backup codes. */
async function enableTwoFactor(agent: Agent, password: string) {
  const res = await agent.post('/api/auth/two-factor/enable').send({ password }).expect(200)
  const secret = secretOf(res.body.totpURI)
  await agent
    .post('/api/auth/two-factor/verify-totp')
    .send({ code: totp(secret) })
    .expect(200)
  return { secret, backupCodes: res.body.backupCodes as string[] }
}

/** Entries after the setup's own (the admin joining the organization). */
const entries = async () => (await t.auditLog()).slice(1)
const actions = async () => (await entries()).map((e) => e.action)

describe('two-factor authentication', () => {
  it('is enabled only once a code from the app confirms it', async () => {
    const admin = await signIn(t, ADMIN.email, ADMIN.password)
    const res = await admin
      .post('/api/auth/two-factor/enable')
      .send({ password: ADMIN.password })
      .expect(200)
    expect(res.body.totpURI).toMatch(/^otpauth:\/\/totp\/Ariane:/)
    expect(res.body.backupCodes).toHaveLength(10)
    expect((await admin.get('/api/me')).body.security.twoFactorEnabled).toBe(false)

    await admin
      .post('/api/auth/two-factor/verify-totp')
      .send({ code: totp(secretOf(res.body.totpURI)) })
      .expect(200)
    expect((await admin.get('/api/me')).body.security).toEqual({
      twoFactorEnabled: true,
      twoFactorRequired: false,
      twoFactorSetupRequired: false,
      hasPassword: true,
    })
    expect(await actions()).toEqual(['auth.sign_in', 'auth.two_factor_enabled'])
  })

  it('asks for a code after the password, and opens the session only then', async () => {
    const { secret } = await enableTwoFactor(
      await signIn(t, ADMIN.email, ADMIN.password),
      ADMIN.password,
    )

    const agent = t.agent()
    const res = await agent
      .post('/api/auth/sign-in/email')
      .send({ email: ADMIN.email, password: ADMIN.password })
      .expect(200)
    expect(res.body).toMatchObject({ twoFactorRedirect: true, twoFactorMethods: ['totp'] })
    await agent.get('/api/me').expect(401)

    await agent
      .post('/api/auth/two-factor/verify-totp')
      .send({ code: totp(secret) === '000000' ? '111111' : '000000' })
      .expect(401)
    await agent
      .post('/api/auth/two-factor/verify-totp')
      .send({ code: totp(secret) })
      .expect(200)
    await agent.get('/api/me').expect(200)

    const log = await entries()
    expect(log.map((e) => e.action)).toEqual([
      'auth.sign_in',
      'auth.two_factor_enabled',
      'auth.two_factor_failed',
      'auth.sign_in',
    ])
    expect(log.at(-1)?.metadata).toEqual({ method: 'two_factor' })
  })

  it('accepts each backup code once', async () => {
    const { backupCodes } = await enableTwoFactor(
      await signIn(t, ADMIN.email, ADMIN.password),
      ADMIN.password,
    )
    const code = backupCodes[0]!

    const first = t.agent()
    await first
      .post('/api/auth/sign-in/email')
      .send({ email: ADMIN.email, password: ADMIN.password })
    await first.post('/api/auth/two-factor/verify-backup-code').send({ code }).expect(200)
    await first.get('/api/me').expect(200)

    const second = t.agent()
    await second
      .post('/api/auth/sign-in/email')
      .send({ email: ADMIN.email, password: ADMIN.password })
    await second.post('/api/auth/two-factor/verify-backup-code').send({ code }).expect(401)
  })
})

describe('sign-in link by email', () => {
  it('signs in an existing account', async () => {
    await t
      .agent()
      .post('/api/auth/sign-in/magic-link')
      .send({ email: ADMIN.email, callbackURL: '/' })
      .expect(200)
    const mail = t.emails.findLast((e) => e.template === 'magic-link')
    if (mail?.template !== 'magic-link') throw new Error('no magic link email')
    expect(mail.to).toBe(ADMIN.email)

    const agent = t.agent()
    const url = new URL(mail.data.url)
    await agent.get(url.pathname + url.search).expect(302)
    await agent.get('/api/me').expect(200)
    expect((await t.auditLog()).at(-1)).toMatchObject({
      action: 'auth.sign_in',
      metadata: { method: 'magic_link' },
    })

    // One use only.
    const again = await t.agent().get(url.pathname + url.search)
    expect(again.headers.location).toContain('error=INVALID_TOKEN')
  })

  it('answers the same for an unknown address, without sending anything', async () => {
    await t
      .agent()
      .post('/api/auth/sign-in/magic-link')
      .send({ email: 'nobody@dupont.example' })
      .expect(200, { status: true })
    expect(t.emails).toHaveLength(0)
  })

  it('sends no link to an account protected by two-factor authentication', async () => {
    await enableTwoFactor(await signIn(t, ADMIN.email, ADMIN.password), ADMIN.password)
    await t.agent().post('/api/auth/sign-in/magic-link').send({ email: ADMIN.email }).expect(200)
    expect(t.emails.map((e) => e.template)).toEqual(['magic-link-unavailable'])
  })
})

describe('audit log', () => {
  it('records failed sign-ins with the address tried', async () => {
    await t
      .agent()
      .post('/api/auth/sign-in/email')
      .send({ email: ADMIN.email, password: 'wrong password!' })
      .expect(401)
    expect(await entries()).toEqual([
      {
        action: 'auth.sign_in_failed',
        actor_email: ADMIN.email,
        organization_id: null,
        metadata: { method: 'password', code: 'INVALID_EMAIL_OR_PASSWORD' },
      },
    ])
  })

  it('records sign-ins on the organization, and invitations', async () => {
    await addMember()
    const log = await t.auditLog()
    expect(log.map((e) => e.action)).toEqual([
      'member.joined',
      'auth.sign_in',
      'member.invited',
      'member.joined',
    ])
    expect(log.every((e) => e.organization_id !== null)).toBe(true)
    expect(log[0]?.metadata).toEqual({ via: 'added', role: 'admin' })
    expect(log[1]?.metadata).toEqual({ method: 'password' })
  })
})

describe('organization security settings', () => {
  it('are reserved to admins', async () => {
    await addMember()
    const member = await signIn(t, MEMBER.email, MEMBER.password)
    await member.get('/api/organization/security').expect(403, { error: 'forbidden' })
  })

  it('normalize allowed domains and refuse public mailboxes', async () => {
    const admin = await signIn(t, ADMIN.email, ADMIN.password)
    await admin
      .patch('/api/organization/security')
      .send({ allowedEmailDomains: ['gmail.com'] })
      .expect(400, { error: 'public_domain' })
    await admin
      .patch('/api/organization/security')
      .send({ allowedEmailDomains: ['not a domain'] })
      .expect(400, { error: 'invalid_domain' })
    const res = await admin
      .patch('/api/organization/security')
      .send({ allowedEmailDomains: ['@Dupont.example', 'dupont.example'] })
      .expect(200)
    expect(res.body).toEqual({ requireTwoFactor: false, allowedEmailDomains: ['dupont.example'] })
    expect((await t.auditLog()).at(-1)?.action).toBe('organization.security_updated')
  })

  it('require two-factor authentication only from an admin who has it', async () => {
    const admin = await signIn(t, ADMIN.email, ADMIN.password)
    await admin
      .patch('/api/organization/security')
      .send({ requireTwoFactor: true })
      .expect(409, { error: 'two_factor_not_enabled' })
    await enableTwoFactor(admin, ADMIN.password)
    await admin.patch('/api/organization/security').send({ requireTwoFactor: true }).expect(200)
  })

  it('hold members without two-factor authentication to its setup', async () => {
    await addMember()
    const admin = await signIn(t, ADMIN.email, ADMIN.password)
    await enableTwoFactor(admin, ADMIN.password)
    await admin.patch('/api/organization/security').send({ requireTwoFactor: true }).expect(200)

    const member = await signIn(t, MEMBER.email, MEMBER.password)
    const me = await member.get('/api/me').expect(200)
    expect(me.body.security).toMatchObject({
      twoFactorEnabled: false,
      twoFactorSetupRequired: true,
    })
    await member
      .get('/api/organization/security')
      .expect(403, { error: 'two_factor_setup_required' })
    const blocked = await member.post('/api/auth/organization/set-active').send({})
    expect(blocked.status).toBe(403)
    expect(blocked.body.code).toBe('TWO_FACTOR_SETUP_REQUIRED')

    await enableTwoFactor(member, MEMBER.password)
    expect((await member.get('/api/me')).body.security.twoFactorSetupRequired).toBe(false)
  })
})

describe('first sign-in with a provider', () => {
  const validate = (email: string, emailVerified = true, providerId = 'google') =>
    t.auth.options.user.validateUserInfo(
      {
        user: { email, emailVerified },
        source: { action: 'create-user', method: 'oauth', oauth: { providerId } },
      },
      // Called outside a request in this test.
      { context: { options: t.auth.options } } as never,
    )

  async function organizationId() {
    const [row] = await t.db.select({ id: schema.organization.id }).from(schema.organization)
    return row!.id
  }

  it('is refused to an address neither invited nor in an allowed domain', async () => {
    expect(await validate('stranger@elsewhere.example')).toMatchObject({ error: 'not_invited' })
    expect((await t.auditLog()).at(-1)).toMatchObject({
      action: 'auth.sign_in_rejected',
      actor_email: 'stranger@elsewhere.example',
      metadata: { method: 'google', reason: 'not_invited' },
    })
  })

  it('is refused when the provider does not vouch for the address', async () => {
    const admin = await signIn(t, ADMIN.email, ADMIN.password)
    await admin
      .patch('/api/organization/security')
      .send({ allowedEmailDomains: ['dupont.example'] })
    expect(await validate('new@dupont.example', false, 'microsoft')).toMatchObject({
      error: 'email_not_verified',
    })
  })

  it('joins the organization that allows the domain, as a member', async () => {
    const admin = await signIn(t, ADMIN.email, ADMIN.password)
    await admin
      .patch('/api/organization/security')
      .send({ allowedEmailDomains: ['dupont.example'] })
    expect(await validate('new@Dupont.example')).toBeUndefined()
    expect(await canJoinWithProvider(t.db, 'new@elsewhere.example')).toBe(false)

    const [user] = await t.db
      .insert(schema.user)
      .values({ id: 'u-new', name: 'Nina', email: 'new@dupont.example', emailVerified: true })
      .returning()
    await joinOnFirstSignIn(t.db, user!, async () => {})
    const members = await t.db.select().from(schema.member).where(eq(schema.member.userId, 'u-new'))
    expect(members).toMatchObject([{ organizationId: await organizationId(), role: 'member' }])
  })

  it('accepts a pending invitation with its role', async () => {
    const admin = await signIn(t, ADMIN.email, ADMIN.password)
    await admin
      .post('/api/auth/organization/invite-member')
      .send({ email: 'Exec@Partner.example', role: 'executive' })
      .expect(200)
    expect(await validate('exec@partner.example')).toBeUndefined()

    const [user] = await t.db
      .insert(schema.user)
      .values({ id: 'u-exec', name: 'Eve', email: 'exec@partner.example', emailVerified: true })
      .returning()
    await joinOnFirstSignIn(t.db, user!, async () => {})
    const [member] = await t.db
      .select()
      .from(schema.member)
      .where(eq(schema.member.userId, 'u-exec'))
    expect(member?.role).toBe('executive')
    const [invitation] = await t.db.select().from(schema.invitation)
    expect(invitation?.status).toBe('accepted')
  })
})
