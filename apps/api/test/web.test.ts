import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import request from 'supertest'
import { afterAll, describe, expect, it } from 'vitest'
import { createTestApp } from './harness'

const webDir = mkdtempSync(join(tmpdir(), 'solen-web-'))
mkdirSync(join(webDir, 'assets'))
writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>Solen</title>')
writeFileSync(join(webDir, 'assets', 'app-1a2b.js'), 'console.log(1)')
const t = createTestApp({ webDir })
afterAll(() => t.close())

describe('compiled interface', () => {
  it('answers index.html for any page, never cached', async () => {
    const response = await request(t.app).get('/projets/42/taches').expect(200)
    expect(response.headers['content-type']).toMatch(/^text\/html/)
    expect(response.headers['cache-control']).toBe('no-cache')
    expect(response.text).toContain('<title>Solen</title>')
  })

  it('serves the built files for a year', async () => {
    const response = await request(t.app).get('/assets/app-1a2b.js').expect(200)
    expect(response.headers['cache-control']).toContain('immutable')
  })

  it('keeps unknown API paths behind the session', async () => {
    await request(t.app).get('/api/nothing-here').expect(401)
  })
})
