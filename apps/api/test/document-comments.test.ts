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
  void ids.lea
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
  await lea.post(`/api/projects/${project.id}/spec`).expect(201)
})

const url = (path = '') => `/api/projects/${project.id}/spec/comments${path}`
const position = (clock: number) => ({
  type: { client: 7, clock: 0 },
  tname: null,
  item: { client: 7, clock },
  assoc: 0,
})
const anchor = { from: position(1), to: position(9) }

interface Thread {
  id: string
  anchor: unknown
  quote: string | null
  resolvedAt: string | null
  resolvedByName: string | null
  comments: {
    id: string
    authorName: string | null
    body: string
    mentions: string[]
    canEdit: boolean
    canDelete: boolean
    editedAt: string | null
  }[]
}
const list = async (agent: Agent) =>
  (await agent.get(url()).expect(200)).body as {
    canComment: boolean
    people: { id: string; name: string }[]
    threads: Thread[]
  }

const comment = async (agent: Agent, body: string, extra: object = {}) =>
  (
    await agent
      .post(url())
      .send({ body, anchor, quote: 'la réservation', ...extra })
      .expect(201)
  ).body.id as string

describe('comments on the cahier des charges', () => {
  it('starts a thread on a passage, with its words quoted', async () => {
    const id = await comment(lea, 'Précisez le paiement.', {
      quote: '  la   réservation\nen ligne ',
    })
    const { threads, canComment } = await list(tom)
    expect(canComment).toBe(true)
    expect(threads).toHaveLength(1)
    expect(threads[0]).toMatchObject({
      id,
      anchor,
      quote: 'la réservation en ligne',
      resolvedAt: null,
      comments: [{ authorName: LEA.name, body: 'Précisez le paiement.', canEdit: false }],
    })
    expect(t.published.some(({ message }) => message.type === 'document.comments')).toBe(true)
  })

  it('also comments on the whole document, without a passage', async () => {
    await lea.post(url()).send({ body: 'Bonne base.' }).expect(201)
    const [thread] = (await list(lea)).threads
    expect(thread).toMatchObject({ anchor: null, quote: null })
  })

  it('refuses an anchor that is not two positions, and an empty or huge text', async () => {
    await lea
      .post(url())
      .send({ body: 'x', anchor: { from: 1, to: 2 } })
      .expect(400)
    await lea.post(url()).send({ body: '   ' }).expect(400)
    await lea
      .post(url())
      .send({ body: 'x'.repeat(2001) })
      .expect(400)
  })

  it('takes replies, in order, and an author edits only her own', async () => {
    const id = await comment(lea, 'Question ?')
    const reply = (
      await tom
        .post(url(`/${id}/replies`))
        .send({ body: 'Réponse.' })
        .expect(201)
    ).body.id as string
    const [thread] = (await list(lea)).threads
    expect(thread!.comments.map((c) => c.body)).toEqual(['Question ?', 'Réponse.'])
    await lea
      .patch(url(`/${id}/comments/${reply}`))
      .send({ body: 'Changé' })
      .expect(403)
    await tom
      .patch(url(`/${id}/comments/${reply}`))
      .send({ body: 'Réponse précisée.' })
      .expect(204)
    const after = (await list(lea)).threads[0]!.comments[1]!
    expect(after.body).toBe('Réponse précisée.')
    expect(after.editedAt).not.toBeNull()
  })

  it('resolves a thread and opens it again', async () => {
    const id = await comment(lea, 'À traiter')
    await tom
      .post(url(`/${id}/resolution`))
      .send({ resolved: true })
      .expect(204)
    expect((await list(lea)).threads[0]).toMatchObject({ resolvedByName: TOM.name })
    expect((await list(lea)).threads[0]!.resolvedAt).not.toBeNull()
    await tom
      .post(url(`/${id}/resolution`))
      .send({ resolved: false })
      .expect(204)
    expect((await list(lea)).threads[0]).toMatchObject({ resolvedAt: null, resolvedByName: null })
  })

  it('writes to the people named with @, once, never to the author', async () => {
    t.emails.length = 0
    const id = await comment(lea, `Qu’en pense @${TOM.name} ? Et @${LEA.name} ?`)
    expect((await list(lea)).threads[0]!.comments[0]!.mentions).toEqual([TOM.name])
    const mails = t.emails.filter((job) => job.template === 'document-mention')
    expect(mails).toHaveLength(1)
    expect(mails[0]).toMatchObject({ to: TOM.email, data: { authorName: LEA.name } })
    // Nobody outside the team is written to, even named.
    t.emails.length = 0
    await tom
      .post(url(`/${id}/replies`))
      .send({ body: `Voir @${GIL.name} et @${ZOE.name}` })
      .expect(201)
    expect(t.emails.filter((job) => job.template === 'document-mention')).toHaveLength(0)
    // An edit writes only to the names it adds.
    const reply = (
      await tom
        .post(url(`/${id}/replies`))
        .send({ body: 'Avis' })
        .expect(201)
    ).body.id
    t.emails.length = 0
    await tom
      .patch(url(`/${id}/comments/${reply}`))
      .send({ body: `Avis, @${LEA.name}` })
      .expect(204)
    expect(t.emails.filter((job) => job.template === 'document-mention')).toMatchObject([
      { to: LEA.email },
    ])
  })

  it('deletes a message, and the thread with its last one, with a trace', async () => {
    const id = await comment(lea, 'Première')
    const reply = (
      await tom
        .post(url(`/${id}/replies`))
        .send({ body: 'Seconde' })
        .expect(201)
    ).body.id as string
    // Thomas may not delete Léa's, but Léa runs the project and may delete his.
    const [thread] = (await list(tom)).threads
    expect(thread!.comments.map((c) => c.canDelete)).toEqual([false, true])
    await tom.delete(url(`/${id}/comments/${thread!.comments[0]!.id}`)).expect(403)
    await lea.delete(url(`/${id}/comments/${reply}`)).expect(204)
    expect((await list(lea)).threads[0]!.comments).toHaveLength(1)
    await lea
      .delete(url(`/${id}/comments/${(await list(lea)).threads[0]!.comments[0]!.id}`))
      .expect(204)
    expect((await list(lea)).threads).toHaveLength(0)
    const trail = await t.db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, 'document.comment_deleted'))
    expect(trail).toHaveLength(2)
    expect(trail.map((row) => (row.metadata as { wholeThread: boolean }).wholeThread)).toEqual([
      false,
      true,
    ])
  })

  it('is read by the direction, never written, and hidden from guests and outsiders', async () => {
    const id = await comment(lea, 'Visible')
    const read = await list(eve)
    expect(read).toMatchObject({ canComment: false, people: [] })
    expect(read.threads[0]!.comments[0]).toMatchObject({ canEdit: false, canDelete: false })
    await eve.post(url()).send({ body: 'Non' }).expect(403)
    await eve
      .post(url(`/${id}/replies`))
      .send({ body: 'Non' })
      .expect(403)
    await eve
      .post(url(`/${id}/resolution`))
      .send({ resolved: true })
      .expect(403)
    await gil.get(url()).expect(404)
    await gil.post(url()).send({ body: 'Non' }).expect(404)
    await zoe.get(url()).expect(404)
    await zoe
      .post(url(`/${id}/replies`))
      .send({ body: 'Non' })
      .expect(404)
  })

  it('does not reach a thread of another project, nor a bad id', async () => {
    const other = (
      await lea
        .post('/api/projects')
        .send({ name: 'Autre', code: 'AUT', phases: [{ name: 'Cadrage' }] })
        .expect(201)
    ).body
    await lea.post(`/api/projects/${other.id}/spec`).expect(201)
    const id = await comment(lea, 'Ici')
    await lea
      .post(`/api/projects/${other.id}/spec/comments/${id}/replies`)
      .send({ body: 'Là' })
      .expect(404)
    await lea.post(url('/pas-un-id/replies')).send({ body: 'x' }).expect(404)
  })

  it('stops once the project is closed', async () => {
    await comment(lea, 'Avant')
    await t.db
      .update(schema.project)
      .set({ status: 'closed' })
      .where(eq(schema.project.id, project.id))
    expect((await list(lea)).canComment).toBe(false)
    await lea.post(url()).send({ body: 'Après' }).expect(409)
  })
})
