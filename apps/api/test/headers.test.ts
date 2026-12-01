import express from 'express'
import request from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { securityHeaders } from '../src/http/security-headers'
import { addMember, createTestApp, setUp, signIn } from './harness'

const t = createTestApp()
afterAll(() => t.close())

beforeEach(async () => {
  await t.reset()
})

describe('security headers', () => {
  it('are on every answer: the API, the sign-in, unknown paths', async () => {
    for (const path of ['/api/health', '/api/auth/get-session', '/api/unknown']) {
      const res = await request(t.app).get(path)
      expect(res.headers['x-content-type-options']).toBe('nosniff')
      expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin')
      expect(res.headers['permissions-policy']).toContain('camera=()')
      expect(res.headers['cross-origin-opener-policy']).toBe('same-origin')
      expect(res.headers['content-security-policy']).toContain("script-src 'self'")
      // The test app is on http://: no HSTS (it would be ignored, and a trap in development).
      expect(res.headers['strict-transport-security']).toBeUndefined()
    }
  })

  it('tell the browser which WebSocket the page may open', async () => {
    const res = await request(t.app).get('/api/health')
    expect(res.headers['content-security-policy']).toContain(
      "connect-src 'self' ws://localhost:5173",
    )
  })

  it('leave a served file its own stricter policy', async () => {
    await setUp(t)
    const lea = { name: 'Léa Martin', email: 'lea@dupont.example', password: 'lea long secret' }
    await addMember(t, lea)
    const agent = await signIn(t, lea.email, lea.password)
    const project = (
      await agent
        .post('/api/projects')
        .send({ name: 'Refonte', code: 'RSW', phases: [{ name: 'Cadrage' }] })
        .expect(201)
    ).body
    const file = (
      await agent
        .post(
          `/api/projects/${project.id}/files?${new URLSearchParams({ name: 'a.txt', type: 'text/plain' })}`,
        )
        .set('Content-Type', 'application/octet-stream')
        .send(Buffer.from('bonjour'))
        .expect(201)
    ).body
    const res = await agent.get(`/api/projects/${project.id}/files/${file.id}/content`).expect(200)
    expect(res.headers['content-security-policy']).toMatch(/^default-src 'none'/)
    expect(res.headers['content-security-policy']).not.toContain("script-src 'self'")
    // The others stay.
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['cross-origin-opener-policy']).toBe('same-origin')
  })

  it('add HSTS only when the app is served over https', async () => {
    const app = express()
    app.use(securityHeaders('https://projets.example.com'))
    app.get('/', (_req, res) => res.end())
    const res = await request(app).get('/')
    expect(res.headers['strict-transport-security']).toBe('max-age=31536000')
    expect(res.headers['content-security-policy']).toContain(
      "connect-src 'self' wss://projets.example.com",
    )
  })
})
