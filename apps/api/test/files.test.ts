import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { purgeTrashedFiles, purgeTrashedProjects, schema } from '@repo/db'
import { eq } from 'drizzle-orm'
import type { Agent } from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { APP_URL } from './env'
import { addMember, createTestApp, setUp, signIn } from './harness'

const t = createTestApp()
afterAll(() => t.close())

const LEA = { name: 'Léa Martin', email: 'lea@dupont.example', password: 'lea long secret' }
const GIL = { name: 'Gilles Petit', email: 'gil@client.example', password: 'gil long secret' }
const EVE = { name: 'Ève Bernard', email: 'eve@dupont.example', password: 'eve long secret' }

let lea: Agent
let gil: Agent
let eve: Agent
let ids: { gil: string }
let project: { id: string }

interface FileView {
  id: string
  folderId: string | null
  name: string
  version: number
  size: number
  contentType: string
  replaced?: boolean
}
interface FolderView {
  id: string
  parentId: string | null
  name: string
  kind: string | null
}

beforeEach(async () => {
  await t.reset()
  await setUp(t)
  await addMember(t, LEA)
  ids = { gil: await addMember(t, GIL) }
  await addMember(t, EVE, 'executive')
  lea = await signIn(t, LEA.email, LEA.password)
  gil = await signIn(t, GIL.email, GIL.password)
  eve = await signIn(t, EVE.email, EVE.password)
  project = (
    await lea
      .post('/api/projects')
      .send({
        name: 'Refonte du site web',
        code: 'RSW',
        phases: [{ name: 'Cadrage' }],
        members: [{ userId: ids.gil, role: 'guest' }],
      })
      .expect(201)
  ).body
})

const list = async (agent: Agent, trash = false) =>
  (
    await agent
      .get(`/api/projects/${project.id}/files${trash ? '?corbeille=true' : ''}`)
      .expect(200)
  ).body as { folders: FolderView[]; files: FileView[] }

const folder = async (name: string) => (await list(lea)).folders.find((f) => f.name === name)!

function upload(
  agent: Agent,
  name: string,
  content: string | Buffer,
  folderId?: string,
  type = 'text/plain',
) {
  const query = new URLSearchParams({ name, type, ...(folderId ? { folderId } : {}) })
  return agent
    .post(`/api/projects/${project.id}/files?${query}`)
    .set('Content-Type', 'application/octet-stream')
    .send(Buffer.isBuffer(content) ? content : Buffer.from(content))
}

const onDisk = (path: string) =>
  readFile(join(t.storageDir, 'projets', 'RSW Refonte du site web', path), 'utf8')

describe('project files', () => {
  it('tell the page the largest file accepted', async () => {
    const { body } = await lea.get(`/api/projects/${project.id}/files`).expect(200)
    expect(body.limits).toEqual({ maxFileBytes: 1024 * 1024 })
  })

  it('start with the default folders', async () => {
    expect((await list(lea)).folders.map((f) => [f.name, f.kind])).toEqual([
      ['Cahier des charges', 'spec'],
      ['Comptes rendus', 'minutes'],
      ['Factures', 'invoices'],
      ['Livrables', 'deliverables'],
    ])
  })

  it('are stored in a tree readable without Ariane', async () => {
    const livrables = await folder('Livrables')
    const { body } = await upload(lea, 'Brief été.txt', 'bonjour', livrables.id).expect(201)
    expect(body).toMatchObject({ name: 'Brief été.txt', version: 1, size: 7, replaced: false })
    expect(await onDisk('Livrables/Brief été.txt')).toBe('bonjour')

    const content = await lea
      .get(`/api/projects/${project.id}/files/${body.id}/content`)
      .expect(200)
    expect(content.headers['content-disposition']).toContain(
      "filename*=UTF-8''Brief%20%C3%A9t%C3%A9.txt",
    )
    expect(content.headers['content-disposition']).toMatch(/^attachment/)
    expect(content.headers['x-content-type-options']).toBe('nosniff')
    expect(content.body.toString()).toBe('bonjour')
  })

  it('previews images and PDF in the page, never anything that could run', async () => {
    const pdf = (
      await upload(lea, 'plan.pdf', '%PDF-1.7', undefined, 'application/pdf').expect(201)
    ).body
    const html = (
      await upload(lea, 'page.html', '<script>x</script>', undefined, 'text/html').expect(201)
    ).body
    const shown = await lea.get(`/api/projects/${project.id}/files/${pdf.id}/content`).expect(200)
    expect(shown.headers['content-type']).toBe('application/pdf')
    expect(shown.headers['content-disposition']).toMatch(/^inline/)
    const page = await lea.get(`/api/projects/${project.id}/files/${html.id}/content`).expect(200)
    expect(page.headers['content-type']).toBe('application/octet-stream')
    expect(page.headers['content-disposition']).toMatch(/^attachment/)
    expect(page.headers['content-security-policy']).toContain("default-src 'none'")
  })

  it('keep the previous contents as a version when a file of the same name arrives', async () => {
    const first = (await upload(lea, 'devis.txt', 'v1').expect(201)).body
    const second = (await upload(lea, 'Devis.txt', 'version 2').expect(201)).body
    expect(second).toMatchObject({
      id: first.id,
      name: 'devis.txt',
      version: 2,
      size: 9,
      replaced: true,
    })
    expect(await onDisk('devis.txt')).toBe('version 2')
    expect(await onDisk(`.versions/${first.id}/1 devis.txt`)).toBe('v1')
    expect((await list(lea)).files).toHaveLength(1)
  })

  it('clean names that a disk would refuse', async () => {
    const { body } = await upload(lea, '../../etc/pass:wd', 'x').expect(201)
    expect(body.name).toBe('-..-etc-pass-wd')
    await upload(lea, '...', 'x').expect(400, { error: 'invalid_name' })
  })

  it('refuse a file past the size limit and leave nothing behind', async () => {
    await upload(lea, 'big.bin', 'x'.repeat(1024 * 1024 + 1)).expect(413, {
      error: 'file_too_large',
    })
    expect((await list(lea)).files).toEqual([])
  })

  it('rename and move files and folders, on the storage too', async () => {
    const livrables = await folder('Livrables')
    const file = (await upload(lea, 'a.txt', 'A').expect(201)).body
    const maquettes = (
      await lea
        .post(`/api/projects/${project.id}/folders`)
        .send({ name: 'Maquettes', parentId: livrables.id })
        .expect(201)
    ).body
    await lea
      .patch(`/api/projects/${project.id}/files/${file.id}`)
      .send({ name: 'accueil.txt', folderId: maquettes.id })
      .expect(200)
    expect(await onDisk('Livrables/Maquettes/accueil.txt')).toBe('A')

    await lea
      .patch(`/api/projects/${project.id}/folders/${maquettes.id}`)
      .send({ name: 'Écrans', parentId: null })
      .expect(200)
    expect(await onDisk('Écrans/accueil.txt')).toBe('A')

    // Names are unique per place, whatever their case; a folder cannot go into itself.
    await upload(lea, 'b.txt', 'B').expect(201)
    await lea
      .post(`/api/projects/${project.id}/folders`)
      .send({ name: 'B.TXT' })
      .expect(409, { error: 'name_taken' })
    const inner = (
      await lea
        .post(`/api/projects/${project.id}/folders`)
        .send({ name: '2026', parentId: maquettes.id })
        .expect(201)
    ).body
    await lea
      .patch(`/api/projects/${project.id}/folders/${maquettes.id}`)
      .send({ parentId: inner.id })
      .expect(400, { error: 'folder_into_itself' })
  })

  it('go to the trash and come back, logged', async () => {
    const file = (await upload(lea, 'notes.txt', 'N').expect(201)).body
    await lea.delete(`/api/projects/${project.id}/files/${file.id}`).expect(204)
    expect((await list(lea)).files).toEqual([])
    expect((await list(lea, true)).files.map((f) => f.name)).toEqual(['notes.txt'])
    expect(await onDisk(`.corbeille/${file.id}/notes.txt`)).toBe('N')

    // Its name is free again: restoring numbers the comer-back.
    await upload(lea, 'notes.txt', 'other').expect(201)
    const restored = await lea
      .post(`/api/projects/${project.id}/files/${file.id}/restore`)
      .expect(200)
    expect(restored.body.name).toBe('notes (2).txt')
    expect(await onDisk('notes (2).txt')).toBe('N')
    const actions = (await t.auditLog()).map((e) => e.action)
    expect(actions).toEqual(expect.arrayContaining(['file.trashed', 'file.restored']))
  })

  it('trash a folder with what it holds; the default folders stay', async () => {
    const archives = (
      await lea.post(`/api/projects/${project.id}/folders`).send({ name: 'Archives' }).expect(201)
    ).body
    await upload(lea, 'vieux.txt', 'V', archives.id).expect(201)
    await lea.delete(`/api/projects/${project.id}/folders/${archives.id}`).expect(204)
    expect((await list(lea)).files).toEqual([])
    expect(await onDisk(`.corbeille/${archives.id}/Archives/vieux.txt`)).toBe('V')
    await lea.post(`/api/projects/${project.id}/folders/${archives.id}/restore`).expect(200)
    expect(await onDisk('Archives/vieux.txt')).toBe('V')
    const livrables = await folder('Livrables')
    await lea
      .delete(`/api/projects/${project.id}/folders/${livrables.id}`)
      .expect(409, { error: 'default_folder' })
  })
})

describe('who sees and changes files', () => {
  it('shows guests the deliverables only, read-only', async () => {
    const livrables = await folder('Livrables')
    const shared = (await upload(lea, 'maquette.txt', 'M', livrables.id).expect(201)).body
    const invoice = (
      await upload(lea, 'facture.txt', 'F', (await folder('Factures')).id).expect(201)
    ).body

    const seen = await list(gil)
    expect(seen.folders.map((f) => f.name)).toEqual(['Livrables'])
    expect(seen.files.map((f) => f.name)).toEqual(['maquette.txt'])
    await gil.get(`/api/projects/${project.id}/files/${shared.id}/content`).expect(200)
    await gil.get(`/api/projects/${project.id}/files/${invoice.id}/content`).expect(404)
    await upload(gil, 'x.txt', 'x', livrables.id).expect(403)
    await gil.get(`/api/projects/${project.id}/files?corbeille=true`).expect(403)
  })

  it('lets the direction read without changing anything', async () => {
    await upload(lea, 'a.txt', 'A').expect(201)
    expect((await list(eve)).files).toHaveLength(1)
    await upload(eve, 'b.txt', 'B').expect(403)
  })
})

describe('the nightly purge', () => {
  const longAgo = () => new Date(Date.now() - 31 * 86_400_000)

  it('deletes for good what stayed in the trash for thirty days, versions included', async () => {
    const old = (await upload(lea, 'old.txt', 'v1').expect(201)).body
    await upload(lea, 'old.txt', 'v2').expect(201)
    const recent = (await upload(lea, 'recent.txt', 'R').expect(201)).body
    const archives = (
      await lea.post(`/api/projects/${project.id}/folders`).send({ name: 'Archives' }).expect(201)
    ).body
    await upload(lea, 'inside.txt', 'I', archives.id).expect(201)
    await lea.delete(`/api/projects/${project.id}/files/${old.id}`).expect(204)
    await lea.delete(`/api/projects/${project.id}/files/${recent.id}`).expect(204)
    await lea.delete(`/api/projects/${project.id}/folders/${archives.id}`).expect(204)
    await t.db
      .update(schema.projectFile)
      .set({ deletedAt: longAgo() })
      .where(eq(schema.projectFile.id, old.id))
    await t.db
      .update(schema.projectFolder)
      .set({ deletedAt: longAgo() })
      .where(eq(schema.projectFolder.id, archives.id))

    expect(await purgeTrashedFiles(t.db, { storages: t.storages })).toBe(2)
    await expect(onDisk(`.corbeille/${old.id}/old.txt`)).rejects.toThrow()
    await expect(onDisk(`.versions/${old.id}/1 old.txt`)).rejects.toThrow()
    await expect(onDisk(`.corbeille/${archives.id}/Archives/inside.txt`)).rejects.toThrow()
    expect(await onDisk(`.corbeille/${recent.id}/recent.txt`)).toBe('R')
    expect((await list(lea, true)).files.map((f) => f.name)).toEqual(['recent.txt'])
    const actions = (await t.auditLog()).map((e) => e.action)
    expect(actions).toEqual(expect.arrayContaining(['file.purged', 'folder.purged']))
  })

  it('removes a purged project’s folder from the storage', async () => {
    await upload(lea, 'a.txt', 'A').expect(201)
    await lea.post(`/api/projects/${project.id}/trash`).expect(204)
    await t.db
      .update(schema.project)
      .set({ deletedAt: longAgo() })
      .where(eq(schema.project.id, project.id))
    expect(await purgeTrashedProjects(t.db, { storages: t.storages })).toBe(1)
    await expect(onDisk('a.txt')).rejects.toThrow()
  })
})

const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'

describe('security of uploads', () => {
  it('runs every file through the antivirus, refuses and logs an infected one', async () => {
    await upload(lea, 'facture.pdf', `%PDF-1.7 ${EICAR}`, undefined, 'application/pdf').expect(
      422,
      {
        error: 'file_infected',
      },
    )
    expect((await list(lea)).files).toEqual([])
    const rejected = (await t.auditLog()).find((e) => e.action === 'file.rejected')
    expect(rejected?.metadata).toMatchObject({
      name: 'facture.pdf',
      signature: 'Eicar-Test-Signature',
    })
    // Nothing left on the storage, not even in the uploads in progress.
    await expect(onDisk('facture.pdf')).rejects.toThrow()
  })

  it('refuses every upload while the antivirus cannot answer', async () => {
    t.antivirus.down = true
    await upload(lea, 'notes.txt', 'N').expect(503, { error: 'antivirus_unavailable' })
    expect((await list(lea)).files).toEqual([])
  })

  it('refuses programs and scripts, whatever their case', async () => {
    for (const name of ['setup.exe', 'Facture.pdf.EXE', 'script.ps1', 'raccourci.lnk']) {
      await upload(lea, name, 'MZ').expect(400, { error: 'blocked_file_type' })
    }
  })

  it('shows a file in the page only when its first bytes prove an image or a PDF', async () => {
    const fake = (
      await upload(lea, 'photo.png', '<script>alert(1)</script>', undefined, 'image/png').expect(
        201,
      )
    ).body
    expect(fake.contentType).toBe('application/octet-stream')
    const served = await lea.get(`/api/projects/${project.id}/files/${fake.id}/content`).expect(200)
    expect(served.headers['content-type']).toBe('application/octet-stream')
    expect(served.headers['content-disposition']).toMatch(/^attachment/)

    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])
    const real = (
      await upload(lea, 'vraie.png', png, undefined, 'application/octet-stream').expect(201)
    ).body
    const shown = await lea.get(`/api/projects/${project.id}/files/${real.id}/content`).expect(200)
    expect(shown.headers['content-type']).toBe('image/png')
    expect(shown.headers['content-security-policy']).toContain('sandbox')
    expect(shown.headers['content-security-policy']).toContain("frame-ancestors 'self'")
    expect(shown.headers['cross-origin-resource-policy']).toBe('same-origin')
  })

  it('strips the invisible characters that disguise a name', async () => {
    const { body } = await upload(lea, 'facture\u202Efdp.txt', 'x').expect(201)
    expect(body.name).toBe('facturefdp.txt')
  })

  it('keeps folders and paths within what a disk allows', async () => {
    let parentId: string | null = null
    for (let depth = 1; depth <= 12; depth++) {
      const created: { body: { id: string } } = await lea
        .post(`/api/projects/${project.id}/folders`)
        .send({ name: `${depth}`, parentId })
        .expect(201)
      parentId = created.body.id
    }
    await lea
      .post(`/api/projects/${project.id}/folders`)
      .send({ name: '13', parentId })
      .expect(400, { error: 'too_deep' })
  })
})

describe('security of the API', () => {
  it('refuses a body that is not raw bytes (what another site can send unasked)', async () => {
    await lea
      .post(`/api/projects/${project.id}/files?name=a.txt`)
      .set('Content-Type', 'text/plain')
      .send('x')
      .expect(415, { error: 'unsupported_media_type' })
    await lea
      .post(`/api/projects/${project.id}/files?name=a.txt`)
      .set('Content-Type', 'multipart/form-data; boundary=x')
      .send('--x--')
      .expect(415)
  })

  it('refuses any change sent from another site', async () => {
    const file = (await upload(lea, 'a.txt', 'A').expect(201)).body
    await lea
      .delete(`/api/projects/${project.id}/files/${file.id}`)
      .set('Origin', 'https://evil.example')
      .expect(403, { error: 'bad_origin' })
    await lea
      .post(`/api/projects/${project.id}/folders`)
      .set('Origin', APP_URL)
      .set('Sec-Fetch-Site', 'cross-site')
      .send({ name: 'X' })
      .expect(403, { error: 'bad_origin' })
    // Reading is not a change: still answered (the session decides).
    await lea
      .get(`/api/projects/${project.id}/files`)
      .set('Origin', 'https://evil.example')
      .expect(200)
    expect((await list(lea)).files).toHaveLength(1)
  })

  it('answers 401 without a session, on every route', async () => {
    const file = (await upload(lea, 'a.txt', 'A').expect(201)).body
    const anonymous = t.agent()
    await anonymous.get(`/api/projects/${project.id}/files`).expect(401)
    await anonymous.get(`/api/projects/${project.id}/files/${file.id}/content`).expect(401)
    await upload(anonymous, 'b.txt', 'B').expect(401)
    await anonymous.delete(`/api/projects/${project.id}/files/${file.id}`).expect(401)
  })

  it('gives nothing to a guest outside Livrables, nor any change', async () => {
    const factures = await folder('Factures')
    const invoice = (await upload(lea, 'facture.txt', 'F', factures.id).expect(201)).body
    const shared = (
      await upload(lea, 'livrable.txt', 'L', (await folder('Livrables')).id).expect(201)
    ).body
    const base = `/api/projects/${project.id}`
    await gil.get(`${base}/files/${invoice.id}/content`).expect(404)
    await gil.patch(`${base}/files/${shared.id}`).send({ name: 'x.txt' }).expect(403)
    await gil.delete(`${base}/files/${shared.id}`).expect(403)
    await gil.post(`${base}/folders`).send({ name: 'X' }).expect(403)
    await gil.patch(`${base}/folders/${factures.id}`).send({ name: 'Y' }).expect(403)
    // A trashed shared file is out of their sight too.
    await lea.delete(`${base}/files/${shared.id}`).expect(204)
    await gil.get(`${base}/files/${shared.id}/content`).expect(404)
  })

  it('keeps a project’s files from members who are not on it', async () => {
    const file = (await upload(lea, 'a.txt', 'A').expect(201)).body
    const tom = { name: 'Thomas Roux', email: 'tom@dupont.example', password: 'tom long secret' }
    await addMember(t, tom)
    const outsider = await signIn(t, tom.email, tom.password)
    await outsider.get(`/api/projects/${project.id}/files`).expect(404)
    await outsider.get(`/api/projects/${project.id}/files/${file.id}/content`).expect(404)
    await upload(outsider, 'b.txt', 'B').expect(404)
  })

  it('never lets another organization reach a file, even with its id', async () => {
    const file = (await upload(lea, 'secret.txt', 'S').expect(201)).body
    const other = { name: 'Paul', email: 'paul@other.example', password: 'other long secret' }
    const { userId } = await t.auth.api.provisionUser({ body: other })
    const organizationId = randomUUID()
    await t.db
      .insert(schema.organization)
      .values({ id: organizationId, name: 'Autre', slug: 'autre', createdAt: new Date() })
    await t.db
      .insert(schema.member)
      .values({ id: randomUUID(), organizationId, userId, role: 'admin', createdAt: new Date() })
    const stranger = await signIn(t, other.email, other.password)
    const base = `/api/projects/${project.id}`
    await stranger.get(`${base}/files`).expect(404)
    await stranger.get(`${base}/files/${file.id}/content`).expect(404)
    await upload(stranger, 'x.txt', 'x').expect(404)
    await stranger.delete(`${base}/files/${file.id}`).expect(404)
  })

  it('does not take a folder of another project as a destination', async () => {
    const other = (
      await lea
        .post('/api/projects')
        .send({ name: 'Autre', code: 'AUT', phases: [{ name: 'A' }] })
        .expect(201)
    ).body as { id: string }
    const theirs = (await lea.get(`/api/projects/${other.id}/files`).expect(200)).body.folders[0].id
    const file = (await upload(lea, 'a.txt', 'A').expect(201)).body
    await upload(lea, 'b.txt', 'B', theirs).expect(400, { error: 'folder_not_found' })
    await lea
      .patch(`/api/projects/${project.id}/files/${file.id}`)
      .send({ folderId: theirs })
      .expect(400, { error: 'folder_not_found' })
    // A file id of this project asked through the other project: unknown there.
    await lea.get(`/api/projects/${other.id}/files/${file.id}/content`).expect(404)
  })
})

describe('versions', () => {
  const base = () => `/api/projects/${project.id}/files`

  it('lists them newest first and serves each one', async () => {
    const file = (await upload(lea, 'devis.txt', 'v1').expect(201)).body
    await upload(lea, 'devis.txt', 'v2').expect(201)
    const { body } = await lea.get(`${base()}/${file.id}/versions`).expect(200)
    expect(body.versions).toMatchObject([
      { number: 2, size: 2, current: true, uploadedByName: LEA.name },
      { number: 1, size: 2, current: false },
    ])
    const old = await lea.get(`${base()}/${file.id}/versions/1/content`).expect(200)
    expect(old.body.toString()).toBe('v1')
    expect(old.headers['x-content-type-options']).toBe('nosniff')
    await lea.get(`${base()}/${file.id}/versions/9/content`).expect(404)
  })

  it('finds an old version after the file is renamed and moved', async () => {
    const file = (await upload(lea, 'a.txt', 'v1').expect(201)).body
    await lea.patch(`${base()}/${file.id}`).send({ name: 'b.txt' }).expect(200)
    await upload(lea, 'b.txt', 'v2').expect(201)
    const livrables = await folder('Livrables')
    await lea
      .patch(`${base()}/${file.id}`)
      .send({ name: 'c.txt', folderId: livrables.id })
      .expect(200)
    await upload(lea, 'c.txt', 'v3', livrables.id).expect(201)
    for (const [number, text] of [
      [1, 'v1'],
      [2, 'v2'],
      [3, 'v3'],
    ] as const) {
      const res = await lea.get(`${base()}/${file.id}/versions/${number}/content`).expect(200)
      expect(res.body.toString()).toBe(text)
    }
  })

  it('restores an old version as a new one, keeping every other, logged', async () => {
    const file = (await upload(lea, 'plan.txt', 'premier').expect(201)).body
    await upload(lea, 'plan.txt', 'second').expect(201)
    const { body } = await lea.post(`${base()}/${file.id}/versions/1/restore`).expect(200)
    expect(body).toMatchObject({ version: 3, size: 7 })
    expect(await onDisk('plan.txt')).toBe('premier')
    const versions = (await lea.get(`${base()}/${file.id}/versions`).expect(200)).body.versions
    expect(versions.map((v: { number: number }) => v.number)).toEqual([3, 2, 1])
    expect((await lea.get(`${base()}/${file.id}/versions/2/content`)).body.toString()).toBe(
      'second',
    )
    const entry = (await t.auditLog()).find((e) => e.action === 'file.version_restored')
    expect(entry?.metadata).toMatchObject({ from: 1, to: 3 })
    await lea
      .post(`${base()}/${file.id}/versions/3/restore`)
      .expect(409, { error: 'already_current' })
  })

  it('takes a new version whatever the name of what is sent', async () => {
    const file = (
      await upload(lea, 'devis.pdf', '%PDF-1.7 v1', undefined, 'application/pdf').expect(201)
    ).body
    const send = (agent: Agent, name: string, content: string) =>
      agent
        .post(
          `${base()}/${file.id}/versions?${new URLSearchParams({ name, type: 'application/pdf' })}`,
        )
        .set('Content-Type', 'application/octet-stream')
        .send(Buffer.from(content))
    const { body } = await send(lea, 'devis_corrige_FINAL.pdf', '%PDF-1.7 v2').expect(201)
    expect(body).toMatchObject({ id: file.id, name: 'devis.pdf', version: 2 })
    expect(await onDisk('devis.pdf')).toBe('%PDF-1.7 v2')
    expect((await list(lea)).files).toHaveLength(1)
    // The same checks as any upload: programs, the antivirus, and who may.
    await send(lea, 'setup.exe', 'MZ').expect(400, { error: 'blocked_file_type' })
    await send(lea, 'devis.pdf', `x ${EICAR}`).expect(422, { error: 'file_infected' })
    await send(gil, 'devis.pdf', 'x').expect(403)
    expect((await lea.get(`${base()}/${file.id}/versions`)).body.versions).toHaveLength(2)
  })

  it('stay with the team: guests see the current file only, the direction reads', async () => {
    const livrables = await folder('Livrables')
    const file = (await upload(lea, 'maquette.txt', 'v1', livrables.id).expect(201)).body
    await upload(lea, 'maquette.txt', 'v2', livrables.id).expect(201)
    await gil.get(`${base()}/${file.id}/versions`).expect(403)
    await gil.get(`${base()}/${file.id}/versions/1/content`).expect(403)
    await gil.post(`${base()}/${file.id}/versions/1/restore`).expect(403)
    await eve.get(`${base()}/${file.id}/versions`).expect(200)
    await eve.post(`${base()}/${file.id}/versions/1/restore`).expect(403)
  })
})
