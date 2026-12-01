import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { schema } from '@repo/db'
import { eq } from 'drizzle-orm'
import type { Agent } from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { addMember, ADMIN, createTestApp, setUp, signIn } from './harness'

const t = createTestApp()
afterAll(() => t.close())

const LEA = { name: 'Léa Martin', email: 'lea@dupont.example', password: 'lea long secret' }

const WEBDAV_URL = process.env.WEBDAV_TEST_URL
const webdav = () => ({
  driver: 'webdav',
  url: WEBDAV_URL,
  username: process.env.WEBDAV_TEST_USER ?? 'ariane',
  password: process.env.WEBDAV_TEST_PASSWORD ?? 'ariane-secret',
  // A prefix per test: runs never see each other's files.
  prefix: `tests/${randomUUID()}`,
})

let admin: Agent
let lea: Agent
let organizationId: string
let project: { id: string }

beforeEach(async () => {
  await t.reset()
  await setUp(t)
  await addMember(t, LEA)
  admin = await signIn(t, ADMIN.email, ADMIN.password)
  lea = await signIn(t, LEA.email, LEA.password)
  organizationId = (await t.db.select().from(schema.organization))[0]!.id
  project = (
    await lea
      .post('/api/projects')
      .send({ name: 'Refonte du site web', code: 'RSW', phases: [{ name: 'Cadrage' }] })
      .expect(201)
  ).body
})

const upload = (agent: Agent, name: string, content: string) =>
  agent
    .post(`/api/projects/${project.id}/files?${new URLSearchParams({ name, type: 'text/plain' })}`)
    .set('Content-Type', 'application/octet-stream')
    .send(Buffer.from(content))

const download = async (agent: Agent, fileId: string) =>
  Buffer.from(
    (await agent.get(`/api/projects/${project.id}/files/${fileId}/content`).buffer().expect(200))
      .body as Buffer,
  ).toString()

const files = async () =>
  (await lea.get(`/api/projects/${project.id}/files`).expect(200)).body.files as {
    id: string
    name: string
  }[]

const stored = async () =>
  (
    await t.db
      .select()
      .from(schema.organizationStorage)
      .where(eq(schema.organizationStorage.organizationId, organizationId))
  )[0]

describe('the organization storage', () => {
  it('is for admins only', async () => {
    await lea.get('/api/organization/storage').expect(403)
    await lea.post('/api/organization/storage/test').send({ driver: 'local' }).expect(403)
    await lea.post('/api/organization/storage').send({ driver: 'local' }).expect(403)
  })

  it('starts on the disk of the server, with nothing stored', async () => {
    const { body } = await admin.get('/api/organization/storage').expect(200)
    expect(body).toMatchObject({
      managedByEnv: false,
      driver: 'local',
      status: 'active',
      hasSecret: false,
      usage: { files: 0, bytes: 0 },
    })
    expect(body.disk.totalBytes).toBeGreaterThan(0)
  })

  it('tells what takes the room: by project, old versions, the heaviest files', async () => {
    await upload(lea, 'gros.txt', 'x'.repeat(300)).expect(201)
    await upload(lea, 'gros.txt', 'y'.repeat(200)).expect(201)
    await upload(lea, 'petit.txt', 'z'.repeat(10)).expect(201)
    const { body } = await admin.get('/api/organization/storage').expect(200)
    expect(body.usage).toMatchObject({
      files: 3,
      bytes: 510,
      oldVersionsBytes: 300,
      projects: [{ name: 'Refonte du site web', bytes: 210 }],
    })
    expect(body.heaviest).toMatchObject([
      { name: 'gros.txt', projectName: 'Refonte du site web', versions: 2, bytes: 500 },
      { name: 'petit.txt', versions: 1, bytes: 10 },
    ])
    expect(body.maxFileBytes).toBe(1024 * 1024)
    expect(body.path).toBe(`${join(t.storageDir, 'projets')}/`)
  })

  it('tests the disk', async () => {
    const { body } = await admin.post('/api/organization/storage/test').send({ driver: 'local' })
    expect(body).toEqual({ ok: true })
  })

  it('says why a storage does not answer, and does not switch to it', async () => {
    const s3 = {
      driver: 's3',
      endpoint: 'http://127.0.0.1:9',
      bucket: 'ariane',
      accessKeyId: 'id',
      secretAccessKey: 'secret',
    }
    const tested = await admin.post('/api/organization/storage/test').send(s3).expect(200)
    expect(tested.body).toMatchObject({ ok: false, code: 'unreachable' })
    const switched = await admin.post('/api/organization/storage').send(s3).expect(422)
    expect(switched.body).toMatchObject({ error: 'storage_test_failed', code: 'unreachable' })
    expect((await stored())?.driver ?? 'local').toBe('local')
  })

  it('asks for the secret of a new S3 or WebDAV storage', async () => {
    await admin
      .post('/api/organization/storage/test')
      .send({ driver: 's3', endpoint: 'http://127.0.0.1:9', bucket: 'b', accessKeyId: 'id' })
      .expect(400)
  })

  it('refuses uploads while the files are being moved, and still serves them', async () => {
    const file = (await upload(lea, 'brief.txt', 'bonjour').expect(201)).body
    await t.db
      .insert(schema.organizationStorage)
      .values({ organizationId, status: 'migrating', targetDriver: 'local', targetConfig: {} })
    const refused = await upload(lea, 'autre.txt', 'x').expect(409)
    expect(refused.body).toEqual({ error: 'storage_migrating' })
    await lea.delete(`/api/projects/${project.id}/files/${file.id}`).expect(409)
    expect(await download(lea, file.id)).toBe('bonjour')
  })

  it('refuses a second switch while one is running, and resumes one that stopped', async () => {
    await upload(lea, 'brief.txt', 'bonjour').expect(201)
    await t.db
      .insert(schema.organizationStorage)
      .values({ organizationId, status: 'migrating', targetDriver: 'local', targetConfig: {} })
    await admin.post('/api/organization/storage').send({ driver: 'local' }).expect(409)

    await t.db
      .update(schema.organizationStorage)
      .set({ updatedAt: new Date(Date.now() - 10 * 60_000) })
      .where(eq(schema.organizationStorage.organizationId, organizationId))
    await admin.post('/api/organization/storage').send({ driver: 'local' }).expect(202)
    expect(t.storageJobs).toHaveLength(1)
    expect(await t.runStorageMigrations()).toEqual(['migrated'])
    expect((await stored())?.status).toBe('active')
    expect(await download(lea, (await files())[0]!.id)).toBe('bonjour')
  })

  it.skipIf(!WEBDAV_URL)(
    'switches at once when there is no file, keeping the secret hidden',
    async () => {
      const body = webdav()
      const { body: view } = await admin.post('/api/organization/storage').send(body).expect(200)
      expect(view).toMatchObject({ driver: 'webdav', status: 'active', hasSecret: true })
      expect(JSON.stringify(view)).not.toContain(body.password)
      expect(JSON.stringify((await admin.get('/api/organization/storage')).body)).not.toContain(
        body.password,
      )
      const row = await stored()
      expect(row?.secret).toMatch(/^v1:/)
      expect(row?.secret).not.toContain(body.password)
      expect(row?.version).toBe(2)
      // New files go to the WebDAV share, not to the disk.
      const file = (await upload(lea, 'brief.txt', 'bonjour').expect(201)).body
      expect(await download(lea, file.id)).toBe('bonjour')
      await expect(
        readFile(join(t.storageDir, 'projets', 'RSW Refonte du site web', 'brief.txt')),
      ).rejects.toThrow()
      const log = await t.auditLog()
      expect(log.find((e) => e.action === 'storage.updated')?.metadata).toMatchObject({
        to: { driver: 'webdav' },
      })
      expect(JSON.stringify(log)).not.toContain(body.password)
    },
  )

  it.skipIf(!WEBDAV_URL)(
    'moves every file, versions and trash included, then switches',
    async () => {
      const first = (await upload(lea, 'brief.txt', 'v1').expect(201)).body
      await upload(lea, 'brief.txt', 'v2').expect(201)
      const trashed = (await upload(lea, 'vieux.txt', 'vieux').expect(201)).body
      await lea.delete(`/api/projects/${project.id}/files/${trashed.id}`).expect(204)

      const switched = await admin.post('/api/organization/storage').send(webdav()).expect(202)
      expect(switched.body).toMatchObject({ status: 'migrating', target: { driver: 'webdav' } })
      expect(t.published.some((p) => p.message.type === 'storage.changed')).toBe(true)

      expect(await t.runStorageMigrations()).toEqual(['migrated'])
      const { body } = await admin.get('/api/organization/storage').expect(200)
      expect(body).toMatchObject({
        driver: 'webdav',
        status: 'active',
        error: null,
        progress: { files: 3, totalFiles: 3 },
      })
      // Served from the new storage now; the old one is untouched.
      expect(await download(lea, first.id)).toBe('v2')
      await lea.post(`/api/projects/${project.id}/files/${trashed.id}/restore`).expect(200)
      expect(await download(lea, trashed.id)).toBe('vieux')
      await expect(
        readFile(join(t.storageDir, 'projets', 'RSW Refonte du site web', 'brief.txt'), 'utf8'),
      ).resolves.toBe('v2')
      expect((await stored())?.version).toBe(2)
      const actions = (await t.auditLog()).map((e) => e.action)
      expect(actions).toEqual(
        expect.arrayContaining(['storage.migration_started', 'storage.migrated']),
      )
    },
  )

  it('stops and keeps the old storage when a file does not match its fingerprint', async () => {
    const file = (await upload(lea, 'brief.txt', 'bonjour').expect(201)).body
    await t.db
      .update(schema.fileVersion)
      .set({ sha256: '0'.repeat(64) })
      .where(eq(schema.fileVersion.fileId, file.id))
    await t.db
      .insert(schema.organizationStorage)
      .values({ organizationId, status: 'migrating', targetDriver: 'local', targetConfig: {} })
    expect(await t.runStorageMigrations()).toEqual([])
    t.storageJobs.push({
      organizationId,
      startedBy: (await t.db.select().from(schema.user))[0]!.id,
    })
    expect(await t.runStorageMigrations()).toEqual(['failed'])
    const row = await stored()
    expect(row).toMatchObject({ status: 'active', driver: 'local' })
    expect(row?.error).toMatch(/fingerprint/)
    expect((await t.auditLog()).map((e) => e.action)).toContain('storage.migration_failed')
    await t.db
      .update(schema.fileVersion)
      .set({ sha256: '1'.repeat(64) })
      .where(eq(schema.fileVersion.fileId, file.id))
    expect(await download(lea, file.id)).toBe('bonjour')
  })
})
