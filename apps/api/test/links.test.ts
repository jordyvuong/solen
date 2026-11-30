import { createServer, type Server } from 'node:http'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { checkLinkUrl, previewLink } from '../src/http/link-preview'
import { ADMIN, createTestApp, setUp, signIn } from './harness'

let server: Server
let base: string

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/page') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end('<html><head><title>Accueil &amp; maquettes v3</title></head><body>…</body></html>')
    } else if (req.url === '/prive') {
      res.writeHead(403).end()
    } else if (req.url === '/redirige') {
      res.writeHead(302, { Location: '/page' }).end()
    } else if (req.url === '/vers-interne') {
      res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data' }).end()
    } else {
      res.writeHead(404).end()
    }
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const address = server.address()
  base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`
})
afterAll(() => new Promise<void>((done) => server.close(() => done())))

/** Reaches the local test server, as if it were on the internet (tests only). */
const local = { isAllowed: (ip: string) => ip === '127.0.0.1' || ip === '::1' }

describe('checking a link', () => {
  it('refuses what is not a public web address', () => {
    for (const url of [
      'ftp://example.com',
      'javascript:alert(1)',
      'https://user:pass@example.com',
      'http://localhost:3000',
      'http://nas.local',
      'http://127.0.0.1',
      'http://[::1]/',
      'http://169.254.169.254/latest/meta-data',
      'pas un lien',
    ]) {
      expect(checkLinkUrl(url)).toBeNull()
    }
    expect(checkLinkUrl('https://www.figma.com/design/x')?.hostname).toBe('www.figma.com')
  })

  it('reads the title of a page that answers, follows a redirect, marks a private one', async () => {
    const url = new URL(`http://127.0.0.1:${new URL(base).port}/page`)
    expect(await previewLink(url, local)).toEqual({
      status: 'ok',
      title: 'Accueil & maquettes v3',
      host: '127.0.0.1',
    })
    const redirected = new URL(`http://127.0.0.1:${new URL(base).port}/redirige`)
    expect((await previewLink(redirected, local)).title).toBe('Accueil & maquettes v3')
    const restricted = new URL(`http://127.0.0.1:${new URL(base).port}/prive`)
    expect((await previewLink(restricted, local)).status).toBe('restricted')
  })

  it('never reaches a private address, even through a name or a redirect', async () => {
    // An address that is not public is refused at connection time, whatever led to it.
    const url = new URL(`http://127.0.0.1:${new URL(base).port}/page`)
    expect((await previewLink(url)).status).toBe('unreachable')
    // A redirect to the cloud's metadata service is not followed.
    const redirect = new URL(`http://127.0.0.1:${new URL(base).port}/vers-interne`)
    expect((await previewLink(redirect, local)).status).toBe('unreachable')
  })
})

describe('POST /api/links/preview', () => {
  const t = createTestApp()
  afterAll(() => t.close())
  beforeEach(async () => {
    await t.reset()
    await setUp(t)
  })

  it('is for signed-in people, and refuses internal addresses', async () => {
    await t.agent().post('/api/links/preview').send({ url: 'https://example.com' }).expect(401)
    const admin = await signIn(t, ADMIN.email, ADMIN.password)
    await admin
      .post('/api/links/preview')
      .send({ url: 'http://169.254.169.254/latest/meta-data' })
      .expect(400, { error: 'invalid_link' })
    // A literal loopback address is refused before anything is opened.
    await admin
      .post('/api/links/preview')
      .send({ url: `http://127.0.0.1:${new URL(base).port}/page` })
      .expect(400, { error: 'invalid_link' })
  })
})
