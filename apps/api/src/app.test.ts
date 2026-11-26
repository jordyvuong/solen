import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createApp } from './app'

describe('GET /health', () => {
  it('returns 200 when every service answers', async () => {
    const app = createApp({ checks: { postgres: async () => {}, redis: async () => {} } })
    const res = await request(app).get('/health')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ status: 'ok', services: { postgres: 'ok', redis: 'ok' } })
  })

  it('returns 503 and names the failing service', async () => {
    const app = createApp({
      checks: {
        postgres: async () => {},
        redis: async () => {
          throw new Error('connection refused')
        },
      },
    })
    const res = await request(app).get('/health')
    expect(res.status).toBe(503)
    expect(res.body).toEqual({ status: 'degraded', services: { postgres: 'ok', redis: 'error' } })
  })
})
