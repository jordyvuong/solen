import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Agent } from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { addMember, createTestApp, setUp, signIn } from './harness'

const t = createTestApp()
afterAll(() => t.close())

const LEA = { name: 'Léa Martin', email: 'lea@dupont.example', password: 'lea long secret' }
const GIL = { name: 'Gilles Petit', email: 'gil@client.example', password: 'gil long secret' }

let lea: Agent
let gil: Agent
let project: { id: string }
let task: { id: string }

beforeEach(async () => {
  await t.reset()
  await setUp(t)
  await addMember(t, LEA)
  const gilId = await addMember(t, GIL)
  lea = await signIn(t, LEA.email, LEA.password)
  gil = await signIn(t, GIL.email, GIL.password)
  project = (
    await lea
      .post('/api/projects')
      .send({
        name: 'Refonte du site web',
        code: 'RSW',
        phases: [{ name: 'Cadrage', criteria: ['Maquette validée'] }],
        members: [{ userId: gilId, role: 'guest' }],
      })
      .expect(201)
  ).body
  task = (
    await lea
      .post(`/api/projects/${project.id}/tasks`)
      .send({ title: 'Maquette : accueil' })
      .expect(201)
  ).body
})

const base = () => `/api/projects/${project.id}`
const onDisk = (path: string) =>
  readFile(join(t.storageDir, 'projets', 'RSW Refonte du site web', path), 'utf8')

function dropInTask(agent: Agent, name: string, content: string) {
  return agent
    .post(`${base()}/tasks/${task.id}/files/upload?${new URLSearchParams({ name })}`)
    .set('Content-Type', 'application/octet-stream')
    .send(Buffer.from(content))
}

function upload(agent: Agent, name: string, content: string, folderId?: string) {
  return agent
    .post(`${base()}/files?${new URLSearchParams({ name, ...(folderId ? { folderId } : {}) })}`)
    .set('Content-Type', 'application/octet-stream')
    .send(Buffer.from(content))
}

const taskFiles = async (agent: Agent) =>
  (await agent.get(`${base()}/tasks/${task.id}/files`).expect(200)).body.files as {
    id: string
    name: string
    version: number
  }[]

describe('files of a task', () => {
  it('keeps a file dropped in a task under Tâches/<number title>, linked to it', async () => {
    const { body } = await dropInTask(lea, 'accueil.png', 'A').expect(201)
    expect(await onDisk('Tâches/RSW-1 Maquette - accueil/accueil.png')).toBe('A')
    expect((await taskFiles(lea)).map((f) => f.name)).toEqual(['accueil.png'])
    // The same name again is a new version of it, still one link.
    await dropInTask(lea, 'accueil.png', 'A2').expect(201)
    expect(await taskFiles(lea)).toMatchObject([{ id: body.id, version: 2 }])
    // The Tâches folder is kept out of the trash like a default folder.
    const folders = (await lea.get(`${base()}/files`).expect(200)).body.folders as {
      id: string
      name: string
    }[]
    const tasks = folders.find((f) => f.name === 'Tâches')!
    await lea.delete(`${base()}/folders/${tasks.id}`).expect(409, { error: 'default_folder' })
  })

  it('makes the task’s folder again if it went to the trash', async () => {
    await dropInTask(lea, 'a.txt', 'A').expect(201)
    const folders = (await lea.get(`${base()}/files`).expect(200)).body.folders as {
      id: string
      name: string
    }[]
    const own = folders.find((f) => f.name.startsWith('RSW-1'))!
    await lea.delete(`${base()}/folders/${own.id}`).expect(204)
    await dropInTask(lea, 'b.txt', 'B').expect(201)
    expect(await onDisk('Tâches/RSW-1 Maquette - accueil/b.txt')).toBe('B')
    // The trashed file is out of the task's list, the new one in.
    expect((await taskFiles(lea)).map((f) => f.name)).toEqual(['b.txt'])
  })

  it('links and unlinks a file of the project, which stays in place', async () => {
    const file = (await upload(lea, 'brief.pdf', 'B').expect(201)).body
    await lea.post(`${base()}/tasks/${task.id}/files`).send({ fileId: file.id }).expect(201)
    await lea.post(`${base()}/tasks/${task.id}/files`).send({ fileId: file.id }).expect(201)
    expect((await taskFiles(lea)).map((f) => f.name)).toEqual(['brief.pdf'])
    await lea.delete(`${base()}/tasks/${task.id}/files/${file.id}`).expect(204)
    expect(await taskFiles(lea)).toEqual([])
    expect(await onDisk('brief.pdf')).toBe('B')
  })

  it('checks uploads like any other, and keeps guests to what they may see', async () => {
    await dropInTask(lea, 'setup.exe', 'MZ').expect(400, { error: 'blocked_file_type' })
    await dropInTask(gil, 'x.txt', 'x').expect(403)
    const livrables = (
      (await lea.get(`${base()}/files`).expect(200)).body.folders as { id: string; name: string }[]
    ).find((f) => f.name === 'Livrables')!
    const shared = (await upload(lea, 'livrable.pdf', 'L', livrables.id).expect(201)).body
    await dropInTask(lea, 'interne.txt', 'I').expect(201)
    await lea.post(`${base()}/tasks/${task.id}/files`).send({ fileId: shared.id }).expect(201)
    expect((await taskFiles(gil)).map((f) => f.name)).toEqual(['livrable.pdf'])
    await gil.post(`${base()}/tasks/${task.id}/files`).send({ fileId: shared.id }).expect(403)
  })
})

describe('a project file as the proof of a criterion', () => {
  async function criterion() {
    const detail = (await lea.get(base()).expect(200)).body
    return {
      phaseId: detail.phases[0].id as string,
      ...(detail.phases[0].criteria[0] as {
        id: string
        evidenceFile: unknown
        evidenceUrl: unknown
      }),
    }
  }

  it('checks the criterion with the file, shown by name to who may open it', async () => {
    const file = (await upload(lea, 'maquette-validee.pdf', 'M').expect(201)).body
    const c = await criterion()
    await lea
      .post(`${base()}/phases/${c.phaseId}/criteria/${c.id}/check`)
      .send({ evidenceFileId: file.id })
      .expect(200)
    expect(await criterion()).toMatchObject({
      evidenceUrl: null,
      evidenceFile: { id: file.id, name: 'maquette-validee.pdf' },
    })
    // A guest does not see the name of a file outside Livrables.
    const seen = (await gil.get(base()).expect(200)).body.phases[0].criteria[0]
    expect(seen.evidenceFile).toBeNull()
    // A link replaces the file, and the other way round.
    await lea
      .post(`${base()}/phases/${c.phaseId}/criteria/${c.id}/check`)
      .send({ evidenceUrl: 'https://github.com/x/y/pull/1' })
      .expect(200)
    expect(await criterion()).toMatchObject({ evidenceFile: null })
  })

  it('keeps a link’s title', async () => {
    const c = await criterion()
    await lea
      .post(`${base()}/phases/${c.phaseId}/criteria/${c.id}/check`)
      .send({
        evidenceUrl: 'https://www.figma.com/design/x',
        evidenceTitle: 'Accueil — maquettes v3',
      })
      .expect(200)
    expect(await criterion()).toMatchObject({
      evidenceUrl: 'https://www.figma.com/design/x',
      evidenceTitle: 'Accueil — maquettes v3',
      evidenceFile: null,
    })
  })

  it('takes a file dropped as the proof, kept under Preuves/<phase>', async () => {
    const c = await criterion()
    const { body } = await lea
      .post(`${base()}/phases/${c.phaseId}/criteria/${c.id}/evidence?name=compte-rendu.pdf`)
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('%PDF-1.7'))
      .expect(201)
    expect(await onDisk('Preuves/Cadrage/compte-rendu.pdf')).toBe('%PDF-1.7')
    expect(await criterion()).toMatchObject({
      status: 'checked',
      evidenceFile: { id: body.id, name: 'compte-rendu.pdf' },
    })
    // Same checks as any upload; guests cannot.
    await lea
      .post(`${base()}/phases/${c.phaseId}/criteria/${c.id}/evidence?name=setup.exe`)
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('MZ'))
      .expect(400, { error: 'blocked_file_type' })
    await gil
      .post(`${base()}/phases/${c.phaseId}/criteria/${c.id}/evidence?name=a.pdf`)
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('x'))
      .expect(403)
  })

  it('takes only a file of this project, out of the trash', async () => {
    const c = await criterion()
    const other = (
      await lea.post('/api/projects').send({ name: 'Autre', code: 'AUT', phases: [{ name: 'A' }] })
    ).body as { id: string }
    const theirs = (
      await lea
        .post(`/api/projects/${other.id}/files?name=x.txt`)
        .set('Content-Type', 'application/octet-stream')
        .send(Buffer.from('x'))
        .expect(201)
    ).body
    await lea
      .post(`${base()}/phases/${c.phaseId}/criteria/${c.id}/check`)
      .send({ evidenceFileId: theirs.id })
      .expect(400, { error: 'file_not_found' })
  })
})
