import { randomUUID } from 'node:crypto'
import { schema } from '@repo/db'
import type { Agent } from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { ADMIN, addMember, createTestApp, setUp, signIn } from './harness'

const t = createTestApp()
afterAll(() => t.close())

const LEA = { name: 'Léa Martin', email: 'lea@dupont.example', password: 'lea long secret' }

/** The first bytes of a PNG, then anything: the API reads the type, not the content. */
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64, 1),
])

let lea: Agent
let admin: Agent
let leaId: string

beforeEach(async () => {
  await t.reset()
  await setUp(t)
  leaId = await addMember(t, LEA)
  lea = await signIn(t, LEA.email, LEA.password)
  admin = await signIn(t, ADMIN.email, ADMIN.password)
})

const upload = (agent: Agent, body: Buffer, type = 'image/png') =>
  agent.put('/api/users/me/avatar').set('Content-Type', type).send(body)

describe('profile photo', () => {
  it('is uploaded, shown to the organization, then removed', async () => {
    const res = await upload(lea, PNG).expect(200)
    expect(res.body.image).toMatch(new RegExp(`^/api/users/${leaId}/avatar\\?v=\\d+$`))
    expect((await lea.get('/api/me')).body.user.image).toBe(res.body.image)

    const photo = await admin.get(`/api/users/${leaId}/avatar`).expect(200)
    expect(photo.headers['content-type']).toBe('image/png')
    expect(photo.headers['cache-control']).toContain('private')
    expect(Buffer.compare(photo.body as Buffer, PNG)).toBe(0)

    await lea.delete('/api/users/me/avatar').expect(204)
    expect((await lea.get('/api/me')).body.user.image).toBeNull()
    await admin.get(`/api/users/${leaId}/avatar`).expect(404)
  })

  it('takes its type from its bytes and refuses anything else', async () => {
    // An SVG announced as a PNG: refused (it could carry scripts).
    await upload(lea, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')).expect(400, {
      error: 'invalid_image',
    })
    await upload(lea, Buffer.alloc(0)).expect(400, { error: 'invalid_image' })
    // Announced as text, but a PNG: stored as a PNG.
    await upload(lea, PNG, 'text/plain').expect(200)
    const photo = await admin.get(`/api/users/${leaId}/avatar`).expect(200)
    expect(photo.headers['content-type']).toBe('image/png')
  })

  it('refuses a file over 512 KB', async () => {
    await upload(lea, Buffer.concat([PNG, Buffer.alloc(512 * 1024)])).expect(413, {
      error: 'too_large',
    })
  })

  it('is not shown outside the organization', async () => {
    const other = randomUUID()
    await t.db
      .insert(schema.user)
      .values({ id: other, name: 'Ailleurs', email: 'x@ailleurs.example' })
    await t.db
      .insert(schema.userAvatar)
      .values({ userId: other, content: PNG, contentType: 'image/png' })
    await admin.get(`/api/users/${other}/avatar`).expect(404)
  })
})
