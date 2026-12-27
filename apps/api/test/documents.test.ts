import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { ServerBlockNoteEditor } from '@blocknote/server-util'
import { HocuspocusProvider } from '@hocuspocus/provider'
import { DOCUMENT_RESET_CODE, SPEC_SECTIONS } from '@repo/core'
import { purgeTrashedFiles, schema } from '@repo/db'
import { eq } from 'drizzle-orm'
import type { Agent } from 'supertest'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import * as Y from 'yjs'
import { createDocumentSync, type DocumentSync } from '../src/document-sync'
import { meetingNotesSchema } from '../src/meeting-notes'
import { createRealtime, type Realtime } from '../src/realtime'
import { APP_URL } from './env'
import { addMember, ADMIN, createTestApp, setUp, signIn } from './harness'

const t = createTestApp()
let server: Server
let realtime: Realtime
let sync: DocumentSync
let socketUrl: string

beforeAll(async () => {
  server = createServer(t.app)
  realtime = createRealtime({ server, auth: t.auth, db: t.db, appUrl: APP_URL })
  sync = createDocumentSync({
    auth: t.auth,
    db: t.db,
    appUrl: APP_URL,
    publish: (organizationId, message) => t.published.push({ organizationId, message }),
  })
  sync.attach(server)
  t.live.read = (documentId) => sync.read(documentId)
  await new Promise<void>((resolve) => server.listen(0, resolve))
  socketUrl = `ws://localhost:${(server.address() as AddressInfo).port}/ws/documents`
})
afterAll(async () => {
  await sync.close()
  await realtime.close()
  await new Promise((resolve) => server.close(resolve))
  await t.close()
})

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

  it('is read by the direction, hidden from guests, started by the team only', async () => {
    await start()
    expect((await specOf(tom)).body).toMatchObject({ canEdit: true })
    expect((await specOf(eve)).body).toMatchObject({ canEdit: false })
    await eve.post(`/api/projects/${project.id}/spec`).expect(403)
    // A guest does not even learn that it exists.
    await specOf(gil, 404)
    await gil.post(`/api/projects/${project.id}/spec`).expect(404)
  })

  it('stays in its project and its organization', async () => {
    await start()
    // Zoé is in the organization but not on the project: she does not see it.
    await specOf(zoe, 404)
  })
})

const editor = ServerBlockNoteEditor.create()
const textOf = (blocks: { content?: unknown }[]) =>
  blocks
    .map((block) =>
      Array.isArray(block.content)
        ? (block.content as { text?: string }[]).map((part) => part.text ?? '').join('')
        : '',
    )
    .join('\n')

/** The session cookie of a signed-in agent, as a browser would send it with the handshake. */
const cookieOf = (agent: Agent) =>
  (
    agent.jar.getCookies({
      domain: '127.0.0.1',
      path: '/',
      secure: false,
      script: false,
    } as never) as unknown as { name: string; value: string }[]
  )
    .map((c) => `${c.name}=${c.value}`)
    .join('; ')

interface Open {
  ydoc: Y.Doc
  provider: HocuspocusProvider
  /** What the person sees. */
  text(): string
  /** Types a paragraph at the end, as the editor would. */
  write(text: string): void
  close(): void
}

/** Documents opened live by the current test. */
const opened = new Set<string>()

/**
 * Resolves once the server let go of every document the test opened: the last socket
 * closed, the save that follows it finished, and the document left memory. Each test
 * then starts from a reset database, with nothing still writing to it.
 */
async function allClosed() {
  await expect.poll(() => [...opened].filter((id) => sync.read(id)), { timeout: 5000 }).toEqual([])
  opened.clear()
}

/** Opens a document live, like the page does; resolves once it is in sync (or refused). */
async function openLive(
  documentId: string,
  cookie: string,
  origin = APP_URL,
  url = socketUrl,
): Promise<Open> {
  class BrowserSocket extends WebSocket {
    constructor(url: string, protocols?: string | string[]) {
      super(url, protocols, { headers: { cookie, origin } })
    }
  }
  opened.add(documentId)
  const ydoc = new Y.Doc()
  const provider = new HocuspocusProvider({
    url: `${url}/${documentId}`,
    name: documentId,
    document: ydoc,
    token: 'session',
    WebSocketPolyfill: BrowserSocket,
    maxAttempts: 1,
  } as never)
  await new Promise<void>((resolve, reject) => {
    provider.on('synced', () => resolve())
    provider.on('authenticationFailed', () => reject(new Error('refused')))
    provider.on('close', () => reject(new Error('closed')))
    setTimeout(() => reject(new Error('no sync')), 4000)
  })
  const fragment = ydoc.getXmlFragment('prosemirror')
  return {
    ydoc,
    provider,
    text: () => textOf(editor.yDocToBlocks(ydoc)),
    write(text) {
      const group = fragment.get(0) as Y.XmlElement
      const source = editor.blocksToYDoc([paragraph(`w-${Math.random()}`, text)] as never)
      const [added] = (source.getXmlFragment('prosemirror').get(0) as Y.XmlElement).toArray()
      group.insert(group.length, [(added as Y.XmlElement).clone()])
    },
    close: () => provider.destroy(),
  }
}

const stored = async (documentId: string) => {
  const [row] = await t.db.select().from(schema.document).where(eq(schema.document.id, documentId))
  return row!
}

describe('live editing', () => {
  // Closing the last connection saves in the background: let it end before the next reset.
  afterEach(allClosed)

  it('opens on the stored blocks, and keeps the Yjs state from then on', async () => {
    const doc = await start()
    const live = await openLive(doc.id, cookieOf(lea))
    expect(live.text()).toContain('Contexte')
    expect(live.text()).toContain('Critères d’acceptation')
    expect((await stored(doc.id)).ydoc).not.toBeNull()
    live.close()
  })

  it('saves what the team types, with its author, and tells the organization', async () => {
    const doc = await start()
    t.published.length = 0
    const live = await openLive(doc.id, cookieOf(tom))
    live.write('Le site actuel est trop lent.')
    await expect
      .poll(async () => textOf((await stored(doc.id)).content as never), { timeout: 5000 })
      .toContain('Le site actuel est trop lent.')
    const spec = (await specOf(lea)).body.document as Doc
    expect(spec.revision).toBeGreaterThan(1)
    expect(spec.updatedByName).toBe(TOM.name)
    expect(t.published.map((p) => p.message)).toContainEqual(
      expect.objectContaining({
        type: 'document.changed',
        projectId: project.id,
        documentId: doc.id,
        updatedByName: TOM.name,
      }),
    )
    live.close()
  })

  it('shows one person’s typing to the other, with nothing lost when both type', async () => {
    const doc = await start()
    const first = await openLive(doc.id, cookieOf(lea))
    const second = await openLive(doc.id, cookieOf(tom))
    first.write('Écrit par Léa.')
    await expect.poll(() => second.text()).toContain('Écrit par Léa.')
    first.write('Encore Léa.')
    second.write('Écrit par Thomas.')
    await expect.poll(() => first.text(), { timeout: 4000 }).toContain('Écrit par Thomas.')
    await expect.poll(() => second.text()).toContain('Encore Léa.')
    first.close()
    second.close()
  })

  it('serves a document back from its state after everyone left', async () => {
    const doc = await start()
    const live = await openLive(doc.id, cookieOf(lea))
    live.write('Gardé.')
    await expect
      .poll(async () => textOf((await stored(doc.id)).content as never), { timeout: 5000 })
      .toContain('Gardé.')
    live.close()
    const again = await openLive(doc.id, cookieOf(tom))
    expect(again.text()).toContain('Gardé.')
    again.close()
  })

  it('lets the direction read, never write', async () => {
    const doc = await start()
    const reader = await openLive(doc.id, cookieOf(eve))
    expect(reader.provider.authorizedScope).toBe('readonly')
    reader.write('Je ne devrais pas pouvoir.')
    // A writer who comes after: once their line is saved, the reader's would be too.
    const writer = await openLive(doc.id, cookieOf(lea))
    writer.write('Écrit par l’équipe.')
    await expect
      .poll(async () => textOf((await stored(doc.id)).content as never), { timeout: 5000 })
      .toContain('Écrit par l’équipe.')
    expect(textOf((await stored(doc.id)).content as never)).not.toContain('Je ne devrais pas')
    expect(writer.text()).not.toContain('Je ne devrais pas')
    writer.close()
    reader.close()
  })

  it('refuses guests, people outside the project, strangers and other origins', async () => {
    const doc = await start()
    await expect(openLive(doc.id, cookieOf(gil))).rejects.toThrow()
    await expect(openLive(doc.id, cookieOf(zoe))).rejects.toThrow()
    await expect(openLive(doc.id, '')).rejects.toThrow()
    await expect(openLive(doc.id, cookieOf(lea), 'https://evil.example')).rejects.toThrow()
    await expect(openLive('00000000-0000-4000-8000-000000000000', cookieOf(lea))).rejects.toThrow()
  })

  it('is read-only once the project is closed', async () => {
    const doc = await start()
    await t.db
      .update(schema.project)
      .set({ status: 'closed' })
      .where(eq(schema.project.id, project.id))
    expect((await specOf(lea)).body).toMatchObject({ canEdit: false })
    const live = await openLive(doc.id, cookieOf(lea))
    expect(live.provider.authorizedScope).toBe('readonly')
    live.close()
  })

  it('drops a connection whose rights changed', async () => {
    const doc = await start()
    const live = await openLive(doc.id, cookieOf(tom))
    const closed = new Promise<void>((resolve) => live.provider.on('close', () => resolve()))
    await t.db
      .update(schema.projectMember)
      .set({ role: 'guest' })
      .where(
        eq(
          schema.projectMember.userId,
          (await t.db.select().from(schema.user).where(eq(schema.user.email, TOM.email)))[0]!.id,
        ),
      )
    await sync.recheck()
    await closed
    live.close()
  })
})

describe('a live document that is not trusted', () => {
  afterEach(allClosed)

  /** Resolves with why the server closed the connection. */
  const closing = (live: Open) =>
    new Promise<{ code: number; reason: string }>((resolve) =>
      live.provider.on('close', ({ event }: { event: { code: number; reason: string } }) => {
        live.close()
        resolve(event)
      }),
    )
  const groupOf = (live: Open) => live.ydoc.getXmlFragment('prosemirror').get(0) as Y.XmlElement

  it.each([
    [
      'an unreadable structure',
      (live: Open) => live.ydoc.getXmlFragment('prosemirror').insert(0, [new Y.XmlText('boom')]),
    ],
    ['more text than a document holds', (live: Open) => live.write('x'.repeat(900 * 1024))],
  ])('drops %s, and goes back to the last good save', async (_name, attack) => {
    const doc = await start()
    const live = await openLive(doc.id, cookieOf(tom))
    live.write('Avant.')
    await expect
      .poll(async () => textOf((await stored(doc.id)).content as never), { timeout: 5000 })
      .toContain('Avant.')
    const closed = closing(live)
    attack(live)
    expect(await closed).toMatchObject({ code: DOCUMENT_RESET_CODE, reason: 'rejected' })

    // Opened again, once the server dropped its copy: the good text is there, and saving works.
    await expect.poll(() => sync.read(doc.id)).toBeUndefined()
    const again = await openLive(doc.id, cookieOf(lea))
    expect(again.text()).toContain('Avant.')
    again.write('Après.')
    await expect
      .poll(async () => textOf((await stored(doc.id)).content as never), { timeout: 5000 })
      .toContain('Après.')
    again.close()
  })

  it('compacts away data hidden outside the text, keeping the text', async () => {
    const doc = await start()
    const live = await openLive(doc.id, cookieOf(tom))
    const closed = closing(live)
    live.ydoc.transact(() => {
      live.ydoc.getMap('hidden').set('payload', 'x'.repeat(500_000))
      groupOf(live)
      live.write('Gardé.')
    })
    expect(await closed).toMatchObject({ code: DOCUMENT_RESET_CODE, reason: 'compacted' })
    const row = await stored(doc.id)
    expect(row.ydoc!.length).toBeLessThan(50_000)
    expect(textOf(row.content as never)).toContain('Gardé.')
  })

  it('signs presence with the session, whatever the page says', async () => {
    const doc = await start()
    const watcher = await openLive(doc.id, cookieOf(lea))
    const liar = await openLive(doc.id, cookieOf(tom))
    watcher.provider.awareness!.setLocalStateField('user', { name: 'Léa' })
    liar.provider.awareness!.setLocalStateField('user', {
      id: 'someone-else',
      name: 'Direction',
      color: 'red;position:fixed;inset:0',
    })
    liar.provider.awareness!.setLocalStateField('banner', 'x'.repeat(1000))
    const seen = () =>
      watcher.provider.awareness!.getStates().get(liar.ydoc.clientID) as
        { user?: { name: string; color: string }; banner?: string } | undefined
    await expect.poll(() => seen()?.user?.name).toBe(TOM.name)
    expect(seen()!.user!.color).toMatch(/^#[0-9A-F]{6}$/)
    expect(seen()!.banner).toBeUndefined()
    watcher.close()
    liar.close()
  })

  it('closes at once when a project change takes a right away', async () => {
    const doc = await start()
    const live = await openLive(doc.id, cookieOf(tom))
    const closed = closing(live)
    const [tomUser] = await t.db.select().from(schema.user).where(eq(schema.user.email, TOM.email))
    await t.db
      .update(schema.projectMember)
      .set({ role: 'guest' })
      .where(eq(schema.projectMember.userId, tomUser!.id))
    const [row] = await t.db.select().from(schema.project).where(eq(schema.project.id, project.id))
    await sync.onPublished(row!.organizationId, { type: 'project.changed', projectId: project.id })
    expect(await closed).toMatchObject({ code: 4401 })
  })

  it('cuts a socket that floods, and caps how many one person opens', async () => {
    const doc = await start()
    const strict = createServer(t.app)
    const limited = createDocumentSync({
      auth: t.auth,
      db: t.db,
      appUrl: APP_URL,
      publish: () => {},
      limits: { messages: 30, socketsPerUser: 1 },
    })
    limited.attach(strict)
    await new Promise<void>((resolve) => strict.listen(0, resolve))
    const url = `ws://localhost:${(strict.address() as AddressInfo).port}/ws/documents`
    const live = await openLive(doc.id, cookieOf(tom), APP_URL, url)
    await expect(openLive(doc.id, cookieOf(tom), APP_URL, url)).rejects.toThrow()
    const closed = closing(live)
    for (let i = 0; i < 40; i += 1) live.write(`n${i}`)
    expect(await closed).toMatchObject({ code: 1008 })
    await limited.close()
    await new Promise((resolve) => strict.close(resolve))
  })
})

describe('documents of reference', () => {
  const base = () => `/api/projects/${project.id}`
  const drop = (agent: Agent, name: string, content: string) =>
    agent
      .post(`${base()}/spec/files/upload?${new URLSearchParams({ name })}`)
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from(content))
  const references = async (agent: Agent) =>
    (await agent.get(`${base()}/spec/files`).expect(200)).body.files as {
      id: string
      name: string
      version: number
    }[]

  it('starts blank when a document received stands for it', async () => {
    const { body } = await lea.post(`${base()}/spec`).send({ blank: true }).expect(201)
    expect(body.document.content).toMatchObject([{ type: 'paragraph', content: [] }])
  })

  it('keeps a dropped file in the folder Cahier des charges, a second drop as its version', async () => {
    await drop(lea, 'appel-offres.pdf', 'A').expect(404)
    await lea.post(`${base()}/spec`).send({ blank: true }).expect(201)
    const { body } = await drop(lea, 'appel-offres.pdf', 'A').expect(201)
    await drop(tom, 'appel-offres.pdf', 'A, rectificatif').expect(201)
    expect(await references(lea)).toMatchObject([{ id: body.id, version: 2 }])
    const folders = (await lea.get(`${base()}/files`).expect(200)).body.folders as {
      id: string
      kind: string | null
    }[]
    expect(body.folderId).toBe(folders.find((folder) => folder.kind === 'spec')!.id)
  })

  it('links a file of the project and unlinks it, leaving it in place', async () => {
    await lea.post(`${base()}/spec`).expect(201)
    const file = (
      await lea
        .post(`${base()}/files?name=annexe.pdf`)
        .set('Content-Type', 'application/octet-stream')
        .send(Buffer.from('B'))
        .expect(201)
    ).body
    await lea.post(`${base()}/spec/files`).send({ fileId: file.id }).expect(201)
    await lea.post(`${base()}/spec/files`).send({ fileId: file.id }).expect(201)
    expect((await references(lea)).map((f) => f.name)).toEqual(['annexe.pdf'])
    // In the trash it leaves the list; restored, it is back.
    await lea.delete(`${base()}/files/${file.id}`).expect(204)
    expect(await references(lea)).toEqual([])
    await lea.post(`${base()}/files/${file.id}/restore`).expect(200)
    expect(await references(lea)).toHaveLength(1)
    await lea.delete(`${base()}/spec/files/${file.id}`).expect(204)
    expect(await references(lea)).toEqual([])
    expect((await lea.get(`${base()}/files`).expect(200)).body.files).toHaveLength(1)
  })

  it('lets the direction read, keeps it from changing, and says nothing to a guest', async () => {
    await lea.post(`${base()}/spec`).expect(201)
    const { body } = await drop(lea, 'brief.pdf', 'C').expect(201)
    expect(await references(eve)).toHaveLength(1)
    await drop(eve, 'x.pdf', 'x').expect(403)
    await eve.delete(`${base()}/spec/files/${body.id}`).expect(403)
    await gil.get(`${base()}/spec/files`).expect(404)
    await gil.post(`${base()}/spec/files`).send({ fileId: body.id }).expect(403)
    await zoe.get(`${base()}/spec/files`).expect(404)
  })
})

describe('versions of the cahier des charges', () => {
  const base = () => `/api/projects/${project.id}`
  const versions = async (agent: Agent) =>
    (await agent.get(`${base()}/spec/versions`).expect(200)).body as {
      versions: {
        id: string
        number: number | null
        status: string
        fromLaunch: boolean
        canDecide: boolean
        canCancel: boolean
        files: { fileId: string; name: string; version: number }[]
        validations: { decision: string; comment: string | null }[]
      }[]
      changed: boolean
      blank: boolean
      canRequest: boolean
      direct: boolean
    }
  const drop = (name: string, content: string) =>
    lea
      .post(`${base()}/spec/files/upload?${new URLSearchParams({ name })}`)
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from(content))
      .expect(201)
  const start = async () => {
    await lea.post(`${base()}/spec`).send({ blank: true }).expect(201)
    return (await drop('appel-offres.txt', 'premier')).body as { id: string }
  }
  /** Tom becomes an approver of the project: requests of others are his to decide. */
  const tomApproves = async () => {
    const [tomRow] = await t.db.select().from(schema.user).where(eq(schema.user.email, TOM.email))
    await lea.patch(`${base()}/members/${tomRow!.id}`).send({ role: 'approver' }).expect(200)
  }
  const ask = (agent: Agent, body: object = {}) => agent.post(`${base()}/spec/versions`).send(body)
  const decide = (agent: Agent, id: string, body: object) =>
    agent.post(`${base()}/spec/versions/${id}/decisions`).send(body)

  it('has nothing to validate with the sections alone', async () => {
    await lea.post(`${base()}/spec`).expect(201)
    expect(await versions(lea)).toMatchObject({ blank: true, versions: [] })
    await ask(lea, { decision: 'approve' }).expect(409, { error: 'nothing_to_validate' })
  })

  it('lets the manager validate directly when no one else would, then only a change', async () => {
    await start()
    expect(await versions(lea)).toMatchObject({ direct: true, canRequest: true, changed: true })
    await ask(lea).expect(409, { error: 'validate_directly' })
    const { body } = await ask(lea, { decision: 'approve' }).expect(201)
    expect(body).toMatchObject({ status: 'approved', number: 1 })
    expect(await versions(lea)).toMatchObject({ changed: false })
    await ask(lea, { decision: 'approve' }).expect(409, { error: 'unchanged' })
    await drop('appel-offres.txt', 'rectificatif')
    expect(await versions(lea)).toMatchObject({ changed: true })
    expect((await ask(lea, { decision: 'approve' }).expect(201)).body.number).toBe(2)
  })

  it('waits for the approver, who refuses with a comment or approves', async () => {
    await tomApproves()
    await start()
    await ask(lea, { decision: 'approve' }).expect(403)
    const first = (await ask(lea, { message: 'À relire' }).expect(201)).body
    expect(t.emails.at(-1)).toMatchObject({ template: 'gate-requested', to: TOM.email })
    await ask(lea).expect(409, { error: 'version_pending' })
    await decide(lea, first.id, { decision: 'approve' }).expect(403)
    expect((await versions(tom)).versions[0]).toMatchObject({ canDecide: true })
    const awaiting = (await tom.get('/api/projects/awaiting').expect(200)).body.gates
    expect(awaiting).toMatchObject([{ id: first.id, kind: 'spec' }])
    await decide(tom, first.id, { decision: 'reject' }).expect(400, { error: 'comment_required' })
    await decide(tom, first.id, { decision: 'reject', comment: 'Il manque le budget' }).expect(
      200,
      {
        status: 'rejected',
      },
    )
    expect(t.emails.at(-1)).toMatchObject({ template: 'gate-decided', to: LEA.email })
    const second = (await ask(lea).expect(201)).body
    await decide(tom, second.id, { decision: 'approve' }).expect(200, { status: 'approved' })
    await decide(tom, second.id, { decision: 'approve' }).expect(409, {
      error: 'version_not_pending',
    })
    expect((await versions(lea)).versions).toMatchObject([
      { number: 1, status: 'approved' },
      { number: null, status: 'rejected', validations: [{ comment: 'Il manque le budget' }] },
    ])
    const actions = (await t.auditLog()).map((entry) => entry.action)
    expect(actions).toEqual(
      expect.arrayContaining([
        'document.validation_requested',
        'document.version_rejected',
        'document.version_approved',
      ]),
    )
  })

  it('lets the requester withdraw, and keeps readers and guests out', async () => {
    await tomApproves()
    await start()
    const { body } = await ask(lea).expect(201)
    await eve.post(`${base()}/spec/versions/${body.id}/cancel`).expect(403)
    expect(await versions(eve)).toMatchObject({ canRequest: false })
    await decide(eve, body.id, { decision: 'approve' }).expect(403)
    await gil.get(`${base()}/spec/versions`).expect(404)
    await gil.get(`${base()}/spec/versions/${body.id}`).expect(404)
    await lea.post(`${base()}/spec/versions/${body.id}/cancel`).expect(204)
    await decide(tom, body.id, { decision: 'approve' }).expect(409, {
      error: 'version_not_pending',
    })
  })

  it('keeps the exact file a version saw, which the trash cannot erase', async () => {
    const file = await start()
    const { body } = await ask(lea, { decision: 'approve' }).expect(201)
    await drop('appel-offres.txt', 'rectificatif')
    const frozen = `${base()}/spec/versions/${body.id}/files/${file.id}/content`
    const read = async (agent: Agent) => {
      const res = await agent
        .get(frozen)
        .buffer(true)
        .parse((response, done) => {
          const chunks: Buffer[] = []
          response.on('data', (chunk: Buffer) => chunks.push(chunk))
          response.on('end', () => done(null, Buffer.concat(chunks)))
        })
        .expect(200)
      return String(res.body)
    }
    expect(await read(eve)).toBe('premier')
    await gil.get(frozen).expect(404)
    await lea.delete(`${base()}/files/${file.id}`).expect(204)
    expect(await read(lea)).toBe('premier')
    await lea
      .post('/api/trash/delete')
      .send({ items: [{ type: 'file', id: file.id }] })
      .expect(409, { error: 'file_held' })
    await lea.post('/api/trash/delete').send({ all: true }).expect(200, { deleted: 0, kept: 1 })
    const later = new Date(Date.now() + 90 * 86_400_000)
    expect(await purgeTrashedFiles(t.db, { storages: t.storages, now: later })).toBe(0)
    expect(await read(lea)).toBe('premier')
    // The whole project still goes, versions and all.
    await lea.post(`${base()}/trash`).expect(204)
    await lea
      .post('/api/trash/delete')
      .send({ items: [{ type: 'project', id: project.id }] })
      .expect(200)
    expect(await t.db.select().from(schema.documentVersion)).toEqual([])
  })

  it('photographs what is on screen, before the live editor saved it', async () => {
    const { body } = await lea.post(`${base()}/spec`).expect(201)
    const live = await openLive(body.document.id, cookieOf(lea))
    live.write('Tapé à l’instant')
    await expect.poll(() => textOf(sync.read(body.document.id) ?? [])).toContain('Tapé à l’instant')
    const version = (await ask(lea, { decision: 'approve' }).expect(201)).body
    const seen = (await lea.get(`${base()}/spec/versions/${version.id}`).expect(200)).body
    expect(textOf(seen.content)).toContain('Tapé à l’instant')
    live.close()
  })

  it('is frozen with the launch the direction approves', async () => {
    const admin = await signIn(t, ADMIN.email, ADMIN.password)
    await admin.patch('/api/organization/validations').send({ launchApproval: true }).expect(200)
    await start()
    const gate = (await lea.post(`${base()}/gates`).send({}).expect(201)).body
    await eve.post(`${base()}/gates/${gate.id}/decisions`).send({ decision: 'approve' }).expect(200)
    expect((await versions(lea)).versions).toMatchObject([
      { number: 1, status: 'approved', fromLaunch: true, files: [{ name: 'appel-offres.txt' }] },
    ])
  })

  describe('compared with the text now', () => {
    interface Compare {
      base: { id: string; number: number | null; status: string }
      summary: { added: number; changed: number; removed: number; files: number; total: number }
      files: { kind: string; name: string }[]
      blocks?: { change: string; block: { id: string }; section: string | null }[]
    }
    const compare = async (agent: Agent, query = '', expected = 200) =>
      (await agent.get(`${base()}/spec/compare${query}`).expect(expected)).body as Compare
    /** Writes the text as it is saved (no editor is open in these tests). */
    const write = (blocks: object[]) =>
      t.db
        .update(schema.document)
        .set({ content: blocks as never })
        .where(eq(schema.document.projectId, project.id))
    const heading = (id: string, text: string) => ({
      id,
      type: 'heading',
      props: { level: 2 },
      content: [{ type: 'text', text, styles: {} }],
      children: [],
    })

    it('has nothing to compare with before a first version', async () => {
      await start()
      await compare(lea, '', 404)
    })

    it('reads the text against the version in force: added, edited and removed', async () => {
      await start()
      await write([
        heading('h', 'Périmètre'),
        paragraph('a', 'Six salles'),
        paragraph('b', 'Bornes'),
      ])
      const first = (await ask(lea, { decision: 'approve' }).expect(201)).body
      expect(await compare(lea)).toMatchObject({ summary: { total: 0 }, base: { id: first.id } })
      await write([
        heading('h', 'Périmètre'),
        paragraph('a', 'Sept salles'),
        paragraph('c', 'Audio-description'),
      ])
      const diff = await compare(lea)
      expect(diff.base).toMatchObject({ number: 1, status: 'approved' })
      expect(diff.summary).toEqual({ added: 1, changed: 1, removed: 1, files: 0, total: 3 })
      expect(diff.blocks?.map((entry) => [entry.change, entry.block.id, entry.section])).toEqual([
        ['same', 'h', 'Périmètre'],
        ['changed', 'a', 'Périmètre'],
        ['removed', 'b', 'Périmètre'],
        ['added', 'c', 'Périmètre'],
      ])
    })

    it('leaves the text out when only the count is asked', async () => {
      await start()
      await ask(lea, { decision: 'approve' }).expect(201)
      await write([paragraph('a', 'Nouveau')])
      const diff = await compare(lea, '?summary=true')
      expect(diff.summary.added).toBe(1)
      expect(diff.blocks).toBeUndefined()
    })

    it('tells the documents of reference that changed', async () => {
      await start()
      await ask(lea, { decision: 'approve' }).expect(201)
      await drop('appel-offres.txt', 'rectificatif')
      await drop('annexe.txt', 'annexe')
      const diff = await compare(lea)
      expect(diff.summary.files).toBe(2)
      expect(diff.files).toEqual(
        expect.arrayContaining([
          { kind: 'replaced', name: 'appel-offres.txt', from: 1, to: 2 },
          { kind: 'added', name: 'annexe.txt' },
        ]),
      )
    })

    it('reads against the version asked for, a request too', async () => {
      await tomApproves()
      await start()
      await write([paragraph('a', 'Première')])
      await ask(lea, { decision: 'approve' }).expect(403)
      const first = (await ask(lea).expect(201)).body
      await decide(tom, first.id, { decision: 'approve' }).expect(200)
      await write([paragraph('a', 'Seconde')])
      const second = (await ask(lea).expect(201)).body
      await write([paragraph('a', 'Seconde'), paragraph('b', 'Troisième')])
      expect((await compare(lea, `?base=${second.id}`)).summary).toMatchObject({
        added: 1,
        changed: 0,
      })
      expect((await compare(lea, `?base=${first.id}`)).summary).toMatchObject({
        added: 1,
        changed: 1,
      })
      expect((await compare(lea, `?base=${second.id}`)).base).toMatchObject({ status: 'pending' })
    })

    it("answers readers, never guests or a version that is not the project's", async () => {
      await start()
      const version = (await ask(lea, { decision: 'approve' }).expect(201)).body
      await compare(eve, '', 200)
      await compare(gil, '', 404)
      await compare(zoe, '', 404)
      await compare(lea, '?base=00000000-0000-4000-8000-000000000000', 404)
      await compare(lea, '?base=not-an-id', 404)
      await compare(lea, `?base=${version.id}`, 200)
    })
  })
})

describe('decisions and actions written in the notes of a meeting', () => {
  afterEach(allClosed)
  const notes = ServerBlockNoteEditor.create({ schema: meetingNotesSchema })

  /** Writes a block of the given type at the end of the notes, as the editor would. */
  function writeBlock(live: Open, type: string, id: string, text: string) {
    const group = live.ydoc.getXmlFragment('prosemirror').get(0) as Y.XmlElement
    const source = notes.blocksToYDoc([
      { id, type, content: [{ type: 'text', text, styles: {} }] },
    ] as never)
    const [added] = (source.getXmlFragment('prosemirror').get(0) as Y.XmlElement).toArray()
    group.insert(group.length, [(added as Y.XmlElement).clone()])
  }

  const open = async () => {
    const created = await lea
      .post(`/api/projects/${project.id}/meetings`)
      .send({ title: 'Point hebdo', startsAt: '2026-12-03T10:00:00.000Z' })
      .expect(201)
    const meetingId = created.body.id as string
    const [row] = await t.db
      .select({ documentId: schema.meeting.documentId })
      .from(schema.meeting)
      .where(eq(schema.meeting.id, meetingId))
    return { meetingId, documentId: row!.documentId }
  }
  const rows = async (meetingId: string) => ({
    decisions: await t.db
      .select()
      .from(schema.meetingDecision)
      .where(eq(schema.meetingDecision.meetingId, meetingId))
      .orderBy(schema.meetingDecision.position),
    actions: await t.db
      .select()
      .from(schema.meetingAction)
      .where(eq(schema.meetingAction.meetingId, meetingId))
      .orderBy(schema.meetingAction.position),
  })

  it('makes a row of each, follows the text, and drops the row with its block', async () => {
    const { meetingId, documentId } = await open()
    // Typed in the side panel: no block, left alone by everything below.
    await lea
      .post(`/api/projects/${project.id}/meetings/${meetingId}/decisions`)
      .send({ body: 'Saisie à droite' })
      .expect(201)
    t.published.length = 0
    const live = await openLive(documentId, cookieOf(tom))
    writeBlock(live, 'decision', 'blk-d', 'On garde la maquette B')
    writeBlock(live, 'action', 'blk-a', 'Livrer la page')
    await expect.poll(async () => (await rows(meetingId)).actions.length, { timeout: 6000 }).toBe(1)
    let now = await rows(meetingId)
    expect(now.decisions.map((r) => [r.body, r.blockId])).toEqual([
      ['Saisie à droite', null],
      ['On garde la maquette B', 'blk-d'],
    ])
    expect(now.decisions[1]?.authorId).not.toBeNull()
    expect(now.actions[0]).toMatchObject({ body: 'Livrer la page', blockId: 'blk-a', done: false })
    expect(
      t.published.some(
        (m) => m.message.type === 'meeting.changed' && m.message.meetingId === meetingId,
      ),
    ).toBe(true)

    // The text is rewritten in the notes: the row follows, whoever it was given to.
    const group = live.ydoc.getXmlFragment('prosemirror').get(0) as Y.XmlElement
    const container = group
      .toArray()
      .find((el) => (el as Y.XmlElement).getAttribute('id') === 'blk-a')
    const text = ((container as Y.XmlElement).get(0) as Y.XmlElement).get(0) as Y.XmlText
    text.delete(0, text.length)
    text.insert(0, 'Livrer la page d’accueil')
    await expect
      .poll(async () => (await rows(meetingId)).actions[0]?.body, { timeout: 6000 })
      .toBe('Livrer la page d’accueil')

    // The block goes: its row goes, the one typed aside stays.
    const index = group
      .toArray()
      .findIndex((el) => (el as Y.XmlElement).getAttribute('id') === 'blk-d')
    group.delete(index, 1)
    await expect
      .poll(async () => (await rows(meetingId)).decisions.length, { timeout: 6000 })
      .toBe(1)
    now = await rows(meetingId)
    expect(now.decisions[0]?.body).toBe('Saisie à droite')
    live.close()
  })
})
