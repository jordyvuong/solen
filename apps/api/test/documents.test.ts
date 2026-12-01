import { SPEC_SECTIONS } from '@repo/core'
import { schema } from '@repo/db'
import { eq } from 'drizzle-orm'
import type { Agent } from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { addMember, createTestApp, setUp, signIn } from './harness'

const t = createTestApp()
afterAll(() => t.close())

const LEA = { name: 'Léa Martin', email: 'lea@dupont.example', password: 'lea long secret' }
const TOM = { name: 'Thomas Roux', email: 'tom@dupont.example', password: 'tom long secret' }
const EVE = { name: 'Ève Bernard', email: 'eve@dupont.example', password: 'eve long secret' }
const GIL = { name: 'Gil Client', email: 'gil@client.example', password: 'gil long secret' }
const ZOE = { name: 'Zoé Autre', email: 'zoe@dupont.example', password: 'zoe long secret' }

let lea: Agent
let tom: Agent
let eve: Agent
let gil: Agent
let zoe: Agent
let project: { id: string }

interface Doc {
  id: string
  kind: string
  title: string
  content: { id: string; type: string; content?: { text: string }[] }[]
  revision: number
  updatedByName: string | null
}

beforeEach(async () => {
  await t.reset()
  await setUp(t)
  const ids = {
    lea: await addMember(t, LEA),
    tom: await addMember(t, TOM),
    eve: await addMember(t, EVE, 'executive'),
    gil: await addMember(t, GIL),
    zoe: await addMember(t, ZOE),
  }
  lea = await signIn(t, LEA.email, LEA.password)
  tom = await signIn(t, TOM.email, TOM.password)
  eve = await signIn(t, EVE.email, EVE.password)
  gil = await signIn(t, GIL.email, GIL.password)
  zoe = await signIn(t, ZOE.email, ZOE.password)
  project = (
    await lea
      .post('/api/projects')
      .send({
        name: 'Refonte du site web',
        code: 'RSW',
        phases: [{ name: 'Cadrage' }],
        members: [
          { userId: ids.tom, role: 'contributor' },
          { userId: ids.gil, role: 'guest' },
        ],
      })
      .expect(201)
  ).body
})

const specOf = async (agent: Agent, expected = 200) =>
  agent.get(`/api/projects/${project.id}/spec`).expect(expected)

const start = async () =>
  (await lea.post(`/api/projects/${project.id}/spec`).expect(201)).body.document as Doc

const paragraph = (id: string, text: string) => ({
  id,
  type: 'paragraph',
  content: [{ type: 'text', text, styles: {} }],
  children: [],
})

describe('the cahier des charges of a project', () => {
  it('is empty at first, and offers its sections to start from', async () => {
    const { body } = await specOf(lea)
    expect(body.document).toBeNull()
    expect(body.canEdit).toBe(true)
    expect(body.template).toHaveLength(SPEC_SECTIONS.length * 2)
  })

  it('starts from the sections, once', async () => {
    const first = await start()
    expect(first).toMatchObject({ kind: 'spec', title: 'Cahier des charges', revision: 1 })
    expect(first.content).toHaveLength(SPEC_SECTIONS.length * 2)
    expect(first.updatedByName).toBe(LEA.name)
    // Asking again gives the same one, not a second.
    const again = (await tom.post(`/api/projects/${project.id}/spec`).expect(200)).body
    expect(again.document.id).toBe(first.id)
    expect(await t.db.select().from(schema.document)).toHaveLength(1)
    expect((await specOf(tom)).body.document.id).toBe(first.id)
  })

  it('is written by the team, read by the direction, hidden from guests', async () => {
    const doc = await start()
    await tom
      .patch(`/api/projects/${project.id}/documents/${doc.id}`)
      .send({ revision: 1, content: [paragraph('a', 'Bonjour')] })
      .expect(200)
    // The direction reads, and cannot write.
    expect((await specOf(eve)).body).toMatchObject({ canEdit: false })
    await eve
      .patch(`/api/projects/${project.id}/documents/${doc.id}`)
      .send({ revision: 2, content: [] })
      .expect(403)
    await eve.post(`/api/projects/${project.id}/spec`).expect(403)
    // A guest does not even learn that it exists.
    await specOf(gil, 404)
    await gil
      .patch(`/api/projects/${project.id}/documents/${doc.id}`)
      .send({ revision: 2, content: [] })
      .expect(404)
    await gil.post(`/api/projects/${project.id}/spec`).expect(404)
  })

  it('stays in its project and its organization', async () => {
    const doc = await start()
    // Zoé is in the organization but not on the project: she does not see it.
    await specOf(zoe, 404)
    await zoe
      .patch(`/api/projects/${project.id}/documents/${doc.id}`)
      .send({ revision: 1, content: [] })
      .expect(404)
    // A document id from another project does not open through this one.
    const other = (
      await lea
        .post('/api/projects')
        .send({ name: 'Autre', code: 'AUT', phases: [{ name: 'Cadrage' }] })
        .expect(201)
    ).body
    await lea
      .patch(`/api/projects/${other.id}/documents/${doc.id}`)
      .send({ revision: 1, content: [] })
      .expect(404)
  })
})

describe('saving', () => {
  it('keeps the blocks and counts the revisions', async () => {
    const doc = await start()
    const saved = (
      await tom
        .patch(`/api/projects/${project.id}/documents/${doc.id}`)
        .send({ revision: 1, content: [paragraph('a', 'Le contexte')] })
        .expect(200)
    ).body.document as Doc
    expect(saved.revision).toBe(2)
    expect(saved.updatedByName).toBe(TOM.name)
    expect((await specOf(lea)).body.document.content).toEqual([paragraph('a', 'Le contexte')])
  })

  it('refuses a save made on an older revision, and returns the current one', async () => {
    const doc = await start()
    await lea
      .patch(`/api/projects/${project.id}/documents/${doc.id}`)
      .send({ revision: 1, content: [paragraph('a', 'Version de Léa')] })
      .expect(200)
    const clash = await tom
      .patch(`/api/projects/${project.id}/documents/${doc.id}`)
      .send({ revision: 1, content: [paragraph('a', 'Version de Thomas')] })
      .expect(409)
    expect(clash.body.error).toBe('document_changed')
    expect(clash.body.document).toMatchObject({ revision: 2, updatedByName: LEA.name })
    // Nothing of Thomas's was kept.
    expect((await specOf(lea)).body.document.content[0].content[0].text).toBe('Version de Léa')
  })

  it('refuses what is not a document, or too big', async () => {
    const doc = await start()
    const save = (body: object) =>
      lea.patch(`/api/projects/${project.id}/documents/${doc.id}`).send(body)
    await save({ revision: 1, content: 'texte' }).expect(400)
    await save({ revision: 1, content: [{ type: 'paragraph' }] }).expect(400)
    await save({ content: [] }).expect(400)
    await save({ revision: 1, title: '' }).expect(400)
    const huge = [paragraph('a', 'x'.repeat(900 * 1024))]
    expect((await save({ revision: 1, content: huge }).expect(413)).body.error).toBe(
      'document_too_large',
    )
    // None of them changed anything.
    expect((await specOf(lea)).body.document.revision).toBe(1)
  })

  it('renames a document', async () => {
    const doc = await start()
    const saved = await lea
      .patch(`/api/projects/${project.id}/documents/${doc.id}`)
      .send({ revision: 1, title: 'Cahier des charges v2' })
      .expect(200)
    expect(saved.body.document).toMatchObject({ title: 'Cahier des charges v2', revision: 2 })
    expect(saved.body.document.content).toHaveLength(SPEC_SECTIONS.length * 2)
  })

  it('tells the organization that a document changed', async () => {
    const doc = await start()
    t.published.length = 0
    await lea
      .patch(`/api/projects/${project.id}/documents/${doc.id}`)
      .send({ revision: 1, content: [] })
      .expect(200)
    expect(t.published.map((p) => p.message)).toContainEqual({
      type: 'document.changed',
      projectId: project.id,
      documentId: doc.id,
    })
  })
})

describe('a closed project', () => {
  it('can be read, not written', async () => {
    const doc = await start()
    await t.db
      .update(schema.project)
      .set({ status: 'closed' })
      .where(eq(schema.project.id, project.id))
    expect((await specOf(lea)).body).toMatchObject({ canEdit: false })
    await lea
      .patch(`/api/projects/${project.id}/documents/${doc.id}`)
      .send({ revision: 1, content: [] })
      .expect(409, { error: 'project_closed' })
  })
})
