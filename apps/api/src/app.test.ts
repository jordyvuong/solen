import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createApp } from './app'

const ok = async () => {}

describe('GET /api/health', () => {
  it('returns 200 when every service answers', async () => {
    const app = createApp({ checks: { postgres: ok, redis: ok } })
    const res = await request(app).get('/api/health')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ status: 'ok', services: { postgres: 'ok', redis: 'ok' } })
  })

  it('returns 503 and names the failing service', async () => {
    const app = createApp({
      checks: {
        postgres: ok,
        redis: async () => {
          throw new Error('connection refused')
        },
      },
    })
    const res = await request(app).get('/api/health')
    expect(res.status).toBe(503)
    expect(res.body).toEqual({ status: 'degraded', services: { postgres: 'ok', redis: 'error' } })
  })
})

describe('web app', () => {
  const webDir = mkdtempSync(join(tmpdir(), 'web-'))
  writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>app</title>')
  const app = createApp({ checks: {}, webDir })

  it('serves index.html for client-side routes', async () => {
    const res = await request(app).get('/projects/42')
    expect(res.status).toBe(200)
    expect(res.text).toContain('<title>app</title>')
  })

  it('keeps unknown API routes as JSON 404', async () => {
    const res = await request(app).get('/api/nope')
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ error: 'not_found' })
  })
})
