import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { schema } from '@repo/db'
import { and, eq } from 'drizzle-orm'
import type { Agent } from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import yauzl from 'yauzl'
import { addMember, createTestApp, setUp, signIn } from './harness'

const t = createTestApp()
afterAll(() => t.close())

const LEA = { name: 'Léa Martin', email: 'lea@dupont.example', password: 'lea long secret' }
const TOM = { name: 'Tom Roux', email: 'tom@dupont.example', password: 'tom long secret' }
const EVE = { name: 'Ève Bernard', email: 'eve@dupont.example', password: 'eve long secret' }
const GIL = { name: 'Gilles Petit', email: 'gil@client.example', password: 'gil long secret' }

let lea: Agent
let tom: Agent
let eve: Agent
let gil: Agent
let projectId: string

beforeEach(async () => {
  await t.reset()
  await setUp(t)
  await addMember(t, LEA)
  const tomId = await addMember(t, TOM)
  await addMember(t, EVE, 'executive')
  const gilId = await addMember(t, GIL)
  lea = await signIn(t, LEA.email, LEA.password)
  tom = await signIn(t, TOM.email, TOM.password)
  eve = await signIn(t, EVE.email, EVE.password)
  gil = await signIn(t, GIL.email, GIL.password)
  projectId = (
    await lea
      .post('/api/projects')
      .send({
        name: 'Refonte du site web',
        code: 'RSW',
        client: 'Mairie de Vincennes',
        phases: [{ name: 'Cadrage' }],
        members: [
          { userId: tomId, role: 'contributor' },
          { userId: gilId, role: 'guest' },
        ],
      })
      .expect(201)
  ).body.id
  await lea.post(`/api/projects/${projectId}/start`).expect(204)
})

const base = () => `/api/projects/${projectId}`

const upload = (name: string, content: string, folderId?: string) => {
  const query = new URLSearchParams({ name, type: 'text/plain', ...(folderId && { folderId }) })
  return lea
    .post(`${base()}/files?${query}`)
    .set('Content-Type', 'application/octet-stream')
    .send(Buffer.from(content))
    .expect(201)
}

/** The answer as bytes, whatever its type says. */
const download = (agent: Agent, query = '?timeZone=Europe%2FParis') =>
  agent
    .get(`${base()}/export${query}`)
    .buffer(true)
    .parse((res, done) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(chunk))
      res.on('end', () => done(null, Buffer.concat(chunks)))
    })

/** Every entry of an archive, by path, as text. */
async function unzip(archive: Buffer) {
  const zip = await yauzl.fromBufferPromise(archive, { lazyEntries: true })
  const entries = new Map<string, string>()
  for await (const entry of zip.eachEntry()) {
    const chunks: Buffer[] = []
    for await (const chunk of await zip.openReadStreamPromise(entry)) chunks.push(chunk as Buffer)
    entries.set(entry.fileName, Buffer.concat(chunks).toString('utf8'))
  }
  return entries
}

const paragraph = (id: string, type: string, text: string) => ({
  id,
  type,
  content: [{ type: 'text', text, styles: {} }],
  children: [],
})

/** The text of a document is only written live: the test puts it where a save would. */
const write = (documentId: string, content: ReturnType<typeof paragraph>[]) =>
  t.db.update(schema.document).set({ content }).where(eq(schema.document.id, documentId))

/** A project with a bit of everything. */
async function fill() {
  const tree = (await lea.get(`${base()}/files`).expect(200)).body
  const deliverables = tree.folders.find((f: { name: string }) => f.name === 'Livrables').id
  await upload('Brief été.txt', 'première', deliverables)
  await upload('Brief été.txt', 'seconde', deliverables)
  const trashed = (await upload('brouillon.txt', 'à jeter')).body
  await lea.delete(`${base()}/files/${trashed.id}`).expect(204)

  await lea.post(`${base()}/spec`).send({}).expect(201)
  const [spec] = await t.db
    .select({ id: schema.document.id })
    .from(schema.document)
    .where(and(eq(schema.document.projectId, projectId), eq(schema.document.kind, 'spec')))
  await write(spec!.id, [paragraph('a', 'paragraph', 'Refaire le site de la mairie.')])

  const task = (
    await lea.post(`${base()}/tasks`).send({ title: '=Maquette ; accueil' }).expect(201)
  ).body
  await lea.post(`${base()}/tasks/${task.id}/comments`).send({ body: 'À voir' }).expect(201)
  const gone = (await lea.post(`${base()}/tasks`).send({ title: 'Abandonnée' }).expect(201)).body
  await lea.delete(`${base()}/tasks/${gone.id}`).expect(204)

  const meeting = async (title: string) =>
    (
      await lea
        .post(`${base()}/meetings`)
        .send({ title, startsAt: '2026-12-03T10:00:00.000Z' })
        .expect(201)
    ).body.id as string
  const kept = await meeting('Point hebdo')
  // Same title, same day: two files.
  await meeting('Point hebdo')
  const dropped = await meeting('Annulée')
  await lea.post(`${base()}/meetings/${dropped}/decisions`).send({ body: 'Oubliée' }).expect(201)
  await lea.delete(`${base()}/meetings/${dropped}`).expect(204)
  await lea.post(`${base()}/meetings/${kept}/decisions`).send({ body: 'On garde B' }).expect(201)
  const [notes] = await t.db
    .select({ id: schema.meeting.documentId })
    .from(schema.meeting)
    .where(eq(schema.meeting.id, kept))
  await write(notes!.id, [paragraph('n', 'decision', 'La maquette B est retenue')])
}

describe('project export', () => {
  it('gathers the whole project into an archive readable without Solen', async () => {
    await fill()
    const res = await download(lea).expect(200)
    expect(res.headers['content-type']).toBe('application/zip')
    expect(res.headers['content-disposition']).toMatch(
      /^attachment; filename="RSW Refonte du site web \(export \d{4}-\d{2}-\d{2}\)\.zip"/,
    )
    const entries = await unzip(res.body)
    expect([...entries.keys()].sort()).toEqual(
      [
        'Anciennes versions des fichiers/Livrables/Brief été (v1).txt',
        'Cahier des charges/Cahier des charges.md',
        'Commentaires des tâches.csv',
        'Comptes rendus/2026-12-03 Point hebdo (2).md',
        'Comptes rendus/2026-12-03 Point hebdo.md',
        'Décisions.csv',
        'Fichiers/Livrables/Brief été.txt',
        'README.md',
        'Projet.md',
        'Tâches.csv',
      ].sort(),
    )
    expect(entries.get('Fichiers/Livrables/Brief été.txt')).toBe('seconde')
    expect(entries.get('Anciennes versions des fichiers/Livrables/Brief été (v1).txt')).toBe(
      'première',
    )
    expect(entries.get('Projet.md')).toContain('- Client : Mairie de Vincennes')
    expect(entries.get('Projet.md')).toContain('- Léa Martin : Chef de projet')
    expect(entries.get('Cahier des charges/Cahier des charges.md')).toContain(
      'Refaire le site de la mairie.',
    )
    const minutes = entries.get('Comptes rendus/2026-12-03 Point hebdo.md')!
    // Ten o'clock in UTC, written for who asks in Paris.
    expect(minutes).toContain('- Date : 3 décembre 2026, 11:00 – 11:30')
    expect(minutes).toContain('**Décision :** La maquette B est retenue')
    expect(minutes).toContain('- On garde B')
    expect(entries.get('Tâches.csv')).toContain(`RSW-1;"'=Maquette ; accueil";À faire`)
    expect(entries.get('Commentaires des tâches.csv')).toContain('RSW-1;Léa Martin;')
    expect(entries.get('Décisions.csv')).toContain('Point hebdo (2026-12-03);On garde B')

    // What is in the trash stays out.
    const all = [...entries.values()].join('\n')
    for (const absent of ['à jeter', 'Abandonnée', 'Oubliée']) expect(all).not.toContain(absent)

    const exported = (await t.auditLog()).filter((entry) => entry.action === 'project.exported')
    expect(exported).toMatchObject([{ actor_email: LEA.email }])
  })

  it('names the files missing from the storage instead of failing', async () => {
    await upload('perdu.txt', 'x')
    await rm(join(t.storageDir, 'projets', 'RSW Refonte du site web', 'perdu.txt'))
    const entries = await unzip((await download(lea).expect(200)).body)
    expect(entries.has('Fichiers/perdu.txt')).toBe(false)
    expect(entries.get('README.md')).toContain('- Fichiers/perdu.txt')
  })

  it('is for who manages the project, a closed one included', async () => {
    await tom.get(`${base()}/export`).expect(403, { error: 'forbidden' })
    await eve.get(`${base()}/export`).expect(403)
    await gil.get(`${base()}/export`).expect(403)
    await t.agent().get(`${base()}/export`).expect(401)
    expect((await t.auditLog()).map((entry) => entry.action)).not.toContain('project.exported')

    await t.db
      .update(schema.project)
      .set({ status: 'closed' })
      .where(eq(schema.project.id, projectId))
    await download(lea, '').expect(200)
  })

  it('does not know a project in the trash', async () => {
    await lea.delete(`${base()}`).expect(204)
    await lea.get(`${base()}/export`).expect(404)
  })
})
