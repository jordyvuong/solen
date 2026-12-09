import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { purgeTrashedTasks, schema } from '@repo/db'
import { eq } from 'drizzle-orm'
import type { Agent } from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { addMember, createTestApp, setUp, signIn } from './harness'

const t = createTestApp()
afterAll(() => t.close())

const LEA = { name: 'Léa Martin', email: 'lea@dupont.example', password: 'lea long secret' }
const TOM = { name: 'Thomas Roux', email: 'tom@dupont.example', password: 'tom long secret' }
const GIL = { name: 'Gilles Petit', email: 'gil@client.example', password: 'gil long secret' }
const EVE = { name: 'Ève Bernard', email: 'eve@dupont.example', password: 'eve long secret' }

let lea: Agent
let tom: Agent
let gil: Agent
let eve: Agent
let project: { id: string }

interface Item {
  type: string
  id: string
  name: string
  key?: string
  deletedByName: string | null
  holds?: Record<string, number>
}

beforeEach(async () => {
  await t.reset()
  await setUp(t)
  await addMember(t, LEA)
  const tomId = await addMember(t, TOM)
  const gilId = await addMember(t, GIL)
  await addMember(t, EVE, 'executive')
  lea = await signIn(t, LEA.email, LEA.password)
  tom = await signIn(t, TOM.email, TOM.password)
  gil = await signIn(t, GIL.email, GIL.password)
  eve = await signIn(t, EVE.email, EVE.password)
  project = (
    await lea
      .post('/api/projects')
      .send({
        name: 'Refonte du site web',
        code: 'RSW',
        phases: [{ name: 'Cadrage' }],
        members: [
          { userId: tomId, role: 'contributor' },
          { userId: gilId, role: 'guest' },
        ],
      })
      .expect(201)
  ).body
})

const trash = async (agent: Agent) =>
  (await agent.get('/api/trash').expect(200)).body as { items: Item[]; projects: { id: string }[] }

function upload(agent: Agent, name: string, content: string) {
  return agent
    .post(`/api/projects/${project.id}/files?${new URLSearchParams({ name })}`)
    .set('Content-Type', 'application/octet-stream')
    .send(Buffer.from(content))
}

async function task(agent: Agent, title: string) {
  return (await agent.post(`/api/projects/${project.id}/tasks`).send({ title }).expect(201))
    .body as {
    id: string
  }
}

/** Léa's project with, in its trash, a task, a file and a folder; and a second project trashed. */
async function fill() {
  const t1 = await task(lea, 'Maquette accueil')
  await tom.delete(`/api/projects/${project.id}/tasks/${t1.id}`).expect(204)
  const file = (await upload(lea, 'devis.txt', 'D').expect(201)).body
  await lea.delete(`/api/projects/${project.id}/files/${file.id}`).expect(204)
  const folder = (
    await lea.post(`/api/projects/${project.id}/folders`).send({ name: 'Archives' }).expect(201)
  ).body
  await lea.delete(`/api/projects/${project.id}/folders/${folder.id}`).expect(204)
  const other = (
    await lea
      .post('/api/projects')
      .send({ name: 'Salon', code: 'SAL', phases: [{ name: 'A' }] })
      .expect(201)
  ).body
  await lea.post(`/api/projects/${other.id}/trash`).expect(204)
  return { task: t1, file, folder, other }
}

describe('the trash', () => {
  it('lists projects, tasks, files and folders, newest first, with who deleted them', async () => {
    const { task: t1, other } = await fill()
    const { items, projects } = await trash(lea)
    expect(items.map((item) => [item.type, item.name])).toEqual([
      ['project', 'Salon'],
      ['folder', 'Archives'],
      ['file', 'devis.txt'],
      ['task', 'Maquette accueil'],
    ])
    expect(items.find((item) => item.id === t1.id)).toMatchObject({
      key: 'RSW-1',
      deletedByName: TOM.name,
    })
    expect(projects.map((p) => p.id).sort()).toEqual([project.id, other.id].sort())
  })

  it('shows each person what they may restore', async () => {
    await fill()
    // Thomas, contributor: the task and the files of the project he works on, not Léa's other project.
    expect((await trash(tom)).items.map((item) => item.type).sort()).toEqual([
      'file',
      'folder',
      'task',
    ])
    // Guests and the direction restore nothing.
    expect((await trash(gil)).items).toEqual([])
    expect((await trash(eve)).items).toEqual([])
  })

  it('remembers who deleted a task, and logs its restoration', async () => {
    const t1 = await task(lea, 'Brief')
    await tom.delete(`/api/projects/${project.id}/tasks/${t1.id}`).expect(204)
    await lea.post(`/api/projects/${project.id}/tasks/${t1.id}/restore`).expect(204)
    expect((await trash(lea)).items).toEqual([])
    expect((await t.auditLog()).map((e) => e.action)).toContain('task.restored')
  })
})

describe('deleting for good, now', () => {
  it('deletes the items picked, logging each with who did it', async () => {
    const { task: t1, file } = await fill()
    const { body } = await tom
      .post('/api/trash/delete')
      .send({
        items: [
          { type: 'task', id: t1.id },
          { type: 'file', id: file.id },
        ],
      })
      .expect(200)
    expect(body.deleted).toBe(2)
    expect((await trash(lea)).items.map((item) => item.type)).toEqual(['project', 'folder'])
    const erased = (await t.auditLog()).filter((e) => e.action.endsWith('.erased'))
    expect(erased.map((e) => [e.action, e.actor_email]).sort()).toEqual([
      ['file.erased', TOM.email],
      ['task.erased', TOM.email],
    ])
    const rows = await t.db.select().from(schema.task).where(eq(schema.task.id, t1.id))
    expect(rows).toEqual([])
    await expect(
      readFile(
        join(
          t.storageDir,
          'projets',
          'RSW Refonte du site web',
          '.corbeille',
          file.id,
          'devis.txt',
        ),
      ),
    ).rejects.toThrow()
  })

  it('refuses the whole request when one item is not the caller’s to delete', async () => {
    const { task: t1, other } = await fill()
    // Thomas does not manage the other project: nothing goes, not even his task.
    await tom
      .post('/api/trash/delete')
      .send({
        items: [
          { type: 'task', id: t1.id },
          { type: 'project', id: other.id },
        ],
      })
      .expect(404)
    expect((await trash(lea)).items).toHaveLength(4)
    // A live task is not in the trash.
    const live = await task(lea, 'Vivante')
    await lea
      .post('/api/trash/delete')
      .send({ items: [{ type: 'task', id: live.id }] })
      .expect(404)
  })

  it('empties the trash, or what a filter keeps', async () => {
    const { other } = await fill()
    await lea
      .post('/api/trash/delete')
      .send({ all: true, type: 'file' })
      .expect(200, { deleted: 2, kept: 0 })
    expect((await trash(lea)).items.map((item) => item.type)).toEqual(['project', 'task'])
    await lea
      .post('/api/trash/delete')
      .send({ all: true, projectId: other.id })
      .expect(200, { deleted: 1, kept: 0 })
    await lea.post('/api/trash/delete').send({ all: true }).expect(200, { deleted: 1, kept: 0 })
    expect((await trash(lea)).items).toEqual([])
    // Guests empty nothing: their trash is empty.
    await gil.post('/api/trash/delete').send({ all: true }).expect(200, { deleted: 0, kept: 0 })
  })
})

describe('the nightly purge of tasks', () => {
  it('deletes tasks left in the trash for thirty days', async () => {
    const old = await task(lea, 'Ancienne')
    const recent = await task(lea, 'Récente')
    for (const { id } of [old, recent]) {
      await lea.delete(`/api/projects/${project.id}/tasks/${id}`).expect(204)
    }
    await t.db
      .update(schema.task)
      .set({ deletedAt: new Date(Date.now() - 31 * 86_400_000) })
      .where(eq(schema.task.id, old.id))
    expect(await purgeTrashedTasks(t.db)).toBe(1)
    expect((await trash(lea)).items.map((item) => item.name)).toEqual(['Récente'])
    expect((await t.auditLog()).find((e) => e.action === 'task.purged')).toMatchObject({
      actor_email: null,
      metadata: { key: 'RSW-1', title: 'Ancienne' },
    })
  })
})
