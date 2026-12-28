import { randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import { schema } from '@repo/db'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { createRealtime, type Realtime } from '../src/realtime'
import { APP_URL } from './env'
import { ADMIN, createTestApp, setUp } from './harness'

const t = createTestApp()
let server: Server
let realtime: Realtime
let wsUrl: string

beforeAll(async () => {
  server = createServer(t.app)
  realtime = createRealtime({ server, auth: t.auth, db: t.db, appUrl: APP_URL })
  await new Promise<void>((resolve) => server.listen(0, resolve))
  wsUrl = `ws://localhost:${(server.address() as AddressInfo).port}/ws`
})
beforeEach(async () => {
  await t.reset()
  await setUp(t)
})
afterAll(async () => {
  await realtime.close()
  await new Promise((resolve) => server.close(resolve))
  await t.close()
})

/** Session cookie of a fresh sign-in, as a browser would send it. */
async function cookieOf(email: string, password: string) {
  const res = await request(t.app)
    .post('/api/auth/sign-in/email')
    .set('Origin', APP_URL)
    .send({ email, password })
    .expect(200)
  const cookies = res.headers['set-cookie'] as unknown as string[]
  return cookies.map((c) => c.split(';')[0]).join('; ')
}

type Connection = { status: number } | { ws: WebSocket; messages: unknown[] }

function connect(headers: Record<string, string>): Promise<Connection> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl, { headers })
    const messages: unknown[] = []
    ws.on('message', (data) => messages.push(JSON.parse(data.toString())))
    ws.on('unexpected-response', (_req, res) => resolve({ status: res.statusCode ?? 0 }))
    ws.on('open', () => resolve({ ws, messages }))
    ws.on('error', reject)
  })
}

async function open(headers: Record<string, string>) {
  const connection = await connect(headers)
  if (!('ws' in connection)) throw new Error(`refused with ${connection.status}`)
  await expect.poll(() => connection.messages).toEqual([{ type: 'hello' }])
  return connection
}

describe('HTTP API: deny by default', () => {
  it('refuses every non-public route without a session, known or not', async () => {
    const anonymous = request(t.app)
    for (const [method, path] of [
      ['get', '/api/me'],
      ['get', '/api/updates'],
      ['post', '/api/updates/check'],
      ['get', '/api/organization/security'],
      ['patch', '/api/organization/security'],
      ['get', '/api/organization/storage'],
      ['get', '/api/projects/00000000-0000-4000-8000-000000000000/spec'],
      ['post', '/api/projects/00000000-0000-4000-8000-000000000000/spec'],
      ['post', '/api/organization/storage'],
      ['post', '/api/organization/storage/test'],
      ['get', '/api/projects'],
      ['delete', '/api/anything/at/all'],
    ] as const) {
      const res = await anonymous[method](path)
      expect({ path, method, status: res.status, body: res.body }).toEqual({
        path,
        method,
        status: 401,
        body: { error: 'unauthenticated' },
      })
    }
  })

  it('leaves only the listed public routes open', async () => {
    await request(t.app).get('/api/health').expect(200)
    await request(t.app).get('/api/setup').expect(200)
    await request(t.app).get('/api/invitations/unknown').expect(404)
  })
})

describe('WebSocket', () => {
  it('refuses connections without a session', async () => {
    expect(await connect({ Origin: APP_URL })).toEqual({ status: 401 })
  })

  it('refuses another site, even with the cookie (cross-site hijacking)', async () => {
    const cookie = await cookieOf(ADMIN.email, ADMIN.password)
    expect(await connect({ Origin: 'https://evil.example', Cookie: cookie })).toEqual({
      status: 403,
    })
  })

  it('delivers messages only to the organization they concern', async () => {
    // A second organization with its own member.
    const other = { name: 'Paul', email: 'paul@other.example', password: 'other long secret' }
    const { userId } = await t.auth.api.provisionUser({ body: other })
    const organizationId = randomUUID()
    await t.db
      .insert(schema.organization)
      .values({ id: organizationId, name: 'Autre', slug: 'autre', createdAt: new Date() })
    await t.db.insert(schema.member).values({
      id: randomUUID(),
      organizationId,
      userId,
      role: 'admin',
      createdAt: new Date(),
    })

    const mine = await open({
      Origin: APP_URL,
      Cookie: await cookieOf(ADMIN.email, ADMIN.password),
    })
    const theirs = await open({
      Origin: APP_URL,
      Cookie: await cookieOf(other.email, other.password),
    })

    realtime.publish(organizationId, { type: 'changed', id: 'p1' })
    await expect.poll(() => theirs.messages.length).toBe(2)
    expect(theirs.messages[1]).toEqual({ type: 'changed', id: 'p1' })
    expect(mine.messages).toEqual([{ type: 'hello' }])
    mine.ws.close()
    theirs.ws.close()
  })

  it('drops a connection that sends a broken frame, without crashing', async () => {
    const cookie = await cookieOf(ADMIN.email, ADMIN.password)
    const { ws } = await open({ Origin: APP_URL, Cookie: cookie })
    const closed = new Promise<void>((resolve) => ws.on('close', () => resolve()))

    // A frame with a reserved opcode: the library rejects it and emits `error`.
    const { _socket } = ws as unknown as { _socket: Socket }
    _socket.write(Buffer.from([0x83, 0x80, 0, 0, 0, 0]))
    await closed
    const next = await open({ Origin: APP_URL, Cookie: cookie })
    next.ws.close()
  })

  it('closes the connection once the session ends', async () => {
    const cookie = await cookieOf(ADMIN.email, ADMIN.password)
    const { ws } = await open({ Origin: APP_URL, Cookie: cookie })
    const closed = new Promise<number>((resolve) => ws.on('close', (code) => resolve(code)))

    await request(t.app)
      .post('/api/auth/sign-out')
      .set('Origin', APP_URL)
      .set('Cookie', cookie)
      .send({})
      .expect(200)
    await realtime.dropEnded()
    expect(await closed).toBe(4401)
  })
})
