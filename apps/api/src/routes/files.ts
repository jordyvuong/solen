import { randomUUID } from 'node:crypto'
import {
  canEditFiles,
  canReadDocuments,
  canPreview,
  cleanFileName,
  DEFAULT_FOLDERS,
  PROOFS_FOLDER,
  TASKS_FOLDER,
  taskFolderName,
  taskKey,
  folderDepth,
  isBlockedFileName,
  MAX_FOLDER_DEPTH,
  storedContentType,
  freeName,
  guestFolderIds,
  isReadOnly,
  projectDirName,
  sameName,
  seesAllFiles,
  storageKey,
  subtreeIds,
  trashPurgeDate,
  uploadKey,
  versionKey,
  type FolderNode,
  type ProjectAccess,
} from '@repo/core'
import { schema, type Database, type StorageResolver } from '@repo/db'
import { FileTooLargeError, type Scanner } from '@repo/storage'
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm'
import type { Request, Response, Router } from 'express'
import { z } from 'zod'
import type { AuditLogger } from '../audit'
import type { Audited, Tx } from '../http/audited'
import { HttpError, parseBody } from '../http/errors'
import { loadProject, type Scope } from '../http/projects'
import { sessionOf } from '../http/session'

/** What the file routes share with the projects router. */
export interface FileContext {
  db: Database
  /** Each organization's storage: `storages.current` acts on the one of the request. */
  storages: StorageResolver
  /** The antivirus every upload goes through before it joins the project. */
  scanner: Scanner
  audit: AuditLogger
  /** Largest file accepted, in bytes. */
  fileMaxBytes: number
  scope: (res: Response) => Promise<Scope>
  audited: Audited
  notify: (s: Scope, projectId: string) => void
}

type Project = typeof schema.project.$inferSelect
type FileRow = typeof schema.projectFile.$inferSelect
type FolderRow = typeof schema.projectFolder.$inferSelect
type TaskRow = typeof schema.task.$inferSelect

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const id = z.string().regex(UUID)
const name = z.string().max(400)

/**
 * Files and folders of a project (docs/adr/0006-fichiers.md). Every change that
 * touches the storage runs in a transaction holding the project's row, so two
 * uploads of one name never cross; the storage moves are undone if it fails.
 */
export function registerFileRoutes(
  router: Router,
  { db, storages, scanner, audit, fileMaxBytes, scope, audited, notify }: FileContext,
) {
  const storage = storages.current

  /**
   * Makes `upload` the file's new current version: the current contents step aside
   * under .versions, named as their version row says, and a version row is added.
   */
  async function newVersion(
    tx: Tx,
    m: ReturnType<typeof moves>,
    {
      dir,
      tree,
      file,
      upload,
      written,
      contentType,
      userId,
    }: {
      dir: string
      tree: Map<string, FolderNode>
      file: FileRow
      upload: string
      written: { size: number; sha256: string }
      contentType: string
      userId: string
    },
  ) {
    const [current] = await tx
      .select({ name: schema.fileVersion.name })
      .from(schema.fileVersion)
      .where(
        and(eq(schema.fileVersion.fileId, file.id), eq(schema.fileVersion.number, file.version)),
      )
      .limit(1)
    const key = storageKey(dir, tree, file)
    await m.move(key, versionKey(dir, file.id, file.version, current?.name ?? file.name))
    await m.move(upload, key)
    const number = file.version + 1
    await tx.insert(schema.fileVersion).values({
      organizationId: file.organizationId,
      projectId: file.projectId,
      fileId: file.id,
      number,
      name: file.name,
      size: written.size,
      contentType,
      sha256: written.sha256,
      uploadedBy: userId,
    })
    const [row] = await tx
      .update(schema.projectFile)
      .set({
        version: number,
        size: written.size,
        contentType,
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(eq(schema.projectFile.id, file.id))
      .returning()
    return row!
  }

  /** The first bytes of a stored file, to tell its real type. */
  async function firstBytes(key: string) {
    const stream = await storage.read(key)
    for await (const chunk of stream) {
      stream.destroy()
      return new Uint8Array(chunk as Buffer).subarray(0, 64)
    }
    return new Uint8Array()
  }

  async function projectFor(res: Response, projectId: string, write: boolean) {
    const s = await scope(res)
    const { project, access } = await loadProject(db, s, projectId)
    if (write) {
      if (!canEditFiles(access)) throw new HttpError(403, 'forbidden')
      if (isReadOnly(project.status)) throw new HttpError(409, 'project_closed')
      // Fail before an upload is received, not after: its bytes would have nowhere to go.
      await storages.assertWritable(db, project.organizationId)
    }
    return { s, project, access }
  }

  /** The project's folder on the storage, fixed by its first file (unique on the storage). */
  async function filesDir(project: Project): Promise<string> {
    if (project.filesDir) return project.filesDir
    const taken = await db
      .select({ dir: schema.project.filesDir })
      .from(schema.project)
      .where(sql`${schema.project.filesDir} is not null`)
    const dir = freeName(
      projectDirName(project.code, project.name),
      taken.map((row) => row.dir!),
    )
    // Another request may have set it first: theirs wins.
    const [row] = await db
      .update(schema.project)
      .set({ filesDir: sql`coalesce(${schema.project.filesDir}, ${dir})` })
      .where(eq(schema.project.id, project.id))
      .returning({ dir: schema.project.filesDir })
    return row!.dir!
  }

  /** The default folders, created the first time someone opens the files of the project. */
  async function ensureDefaultFolders(project: Project) {
    await db
      .insert(schema.projectFolder)
      .values(
        DEFAULT_FOLDERS.map((folder) => ({
          organizationId: project.organizationId,
          projectId: project.id,
          name: folder.name,
          kind: folder.kind,
        })),
      )
      .onConflictDoNothing()
  }

  async function folderRows(executor: Database | Tx, projectId: string) {
    return executor
      .select()
      .from(schema.projectFolder)
      .where(eq(schema.projectFolder.projectId, projectId))
  }

  function treeOf(folders: FolderRow[]): Map<string, FolderNode> {
    return new Map(folders.map((folder) => [folder.id, folder]))
  }

  /** True when the folder and all its parents are live. */
  function isLive(tree: Map<string, FolderNode>, folderId: string | null): boolean {
    let current = folderId
    while (current) {
      const folder = tree.get(current)
      if (!folder || folder.deletedAt) return false
      current = folder.parentId
    }
    return true
  }

  /** Holds the project's row until the transaction ends: file changes of a project queue up. */
  async function lockProject(tx: Tx, projectId: string) {
    const [project] = await tx
      .select({ organizationId: schema.project.organizationId })
      .from(schema.project)
      .where(eq(schema.project.id, projectId))
      .for('update')
    // No change of files while the organization's storage is being migrated.
    if (project) await storages.assertWritable(tx, project.organizationId)
  }

  /** Names already used at a place, files and folders alike (they share the disk folder). */
  async function namesAt(tx: Tx, projectId: string, folderId: string | null, except?: string) {
    const place = (
      column: typeof schema.projectFile.folderId | typeof schema.projectFolder.parentId,
    ) => (folderId ? eq(column, folderId) : isNull(column))
    const [files, folders] = await Promise.all([
      tx
        .select({ id: schema.projectFile.id, name: schema.projectFile.name })
        .from(schema.projectFile)
        .where(
          and(
            eq(schema.projectFile.projectId, projectId),
            place(schema.projectFile.folderId),
            isNull(schema.projectFile.deletedAt),
          ),
        ),
      tx
        .select({ id: schema.projectFolder.id, name: schema.projectFolder.name })
        .from(schema.projectFolder)
        .where(
          and(
            eq(schema.projectFolder.projectId, projectId),
            place(schema.projectFolder.parentId),
            isNull(schema.projectFolder.deletedAt),
          ),
        ),
    ])
    return [...files, ...folders].filter((row) => row.id !== except).map((row) => row.name)
  }

  /**
   * Storage moves done for a change, undone in reverse if the change fails, so
   * the files stay where the database says they are.
   */
  function moves() {
    const done: [string, string][] = []
    return {
      async move(from: string, to: string, { optional = false } = {}) {
        if (from === to) return
        if (optional && !(await storage.stat(from))) return
        await storage.move(from, to)
        done.push([from, to])
      },
      async undo() {
        for (const [from, to] of done.reverse()) {
          await storage.move(to, from).catch((error: unknown) => {
            console.error('could not undo a storage move', { from, to, error })
          })
        }
      },
    }
  }

  async function withMoves<T>(work: (m: ReturnType<typeof moves>) => Promise<T>): Promise<T> {
    const m = moves()
    try {
      return await work(m)
    } catch (error) {
      await m.undo()
      throw error
    }
  }

  async function loadFile(projectId: string, fileId: string) {
    if (!UUID.test(fileId)) throw new HttpError(404, 'not_found')
    const [file] = await db
      .select()
      .from(schema.projectFile)
      .where(and(eq(schema.projectFile.id, fileId), eq(schema.projectFile.projectId, projectId)))
      .limit(1)
    if (!file) throw new HttpError(404, 'not_found')
    return file
  }

  async function loadFolder(projectId: string, folderId: string) {
    if (!UUID.test(folderId)) throw new HttpError(404, 'not_found')
    const [folder] = await db
      .select()
      .from(schema.projectFolder)
      .where(
        and(eq(schema.projectFolder.id, folderId), eq(schema.projectFolder.projectId, projectId)),
      )
      .limit(1)
    if (!folder) throw new HttpError(404, 'not_found')
    return folder
  }

  /** A live folder of the project to put something in (null: the root). */
  function checkPlace(tree: Map<string, FolderNode>, folderId: string | null) {
    if (folderId && !isLive(tree, folderId)) throw new HttpError(400, 'folder_not_found')
  }

  /** Guests see Livrables and what it holds, nothing else (404 like an unknown file). */
  function visibleTo(access: ProjectAccess, tree: Map<string, FolderNode>) {
    if (seesAllFiles(access)) return () => true
    const allowed = guestFolderIds(tree.values())
    return (folderId: string | null) => folderId !== null && allowed.has(folderId)
  }

  function cleanName(input: string) {
    const cleaned = cleanFileName(input)
    if (!cleaned) throw new HttpError(400, 'invalid_name')
    return cleaned
  }

  /** People's names for "modifié par". */
  async function names(organizationId: string) {
    const rows = await db
      .select({ id: schema.user.id, name: schema.user.name })
      .from(schema.member)
      .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
      .where(eq(schema.member.organizationId, organizationId))
    return new Map(rows.map((row) => [row.id, row.name]))
  }

  function fileView(file: FileRow, people: Map<string, string>) {
    return {
      id: file.id,
      folderId: file.folderId,
      name: file.name,
      version: file.version,
      size: file.size,
      contentType: file.contentType,
      createdAt: file.createdAt,
      updatedAt: file.updatedAt,
      updatedByName: file.updatedBy ? (people.get(file.updatedBy) ?? null) : null,
      deletedAt: file.deletedAt,
      deletedByName: file.deletedBy ? (people.get(file.deletedBy) ?? null) : null,
      purgeAt: file.deletedAt ? trashPurgeDate(file.deletedAt) : null,
    }
  }

  function folderView(folder: FolderRow, people: Map<string, string>) {
    return {
      id: folder.id,
      parentId: folder.parentId,
      name: folder.name,
      kind: folder.kind,
      createdAt: folder.createdAt,
      deletedAt: folder.deletedAt,
      deletedByName: folder.deletedBy ? (people.get(folder.deletedBy) ?? null) : null,
      purgeAt: folder.deletedAt ? trashPurgeDate(folder.deletedAt) : null,
    }
  }

  /**
   * The project's files and folders. With `?corbeille=true`, what is in its trash
   * instead: the items put there themselves (a trashed folder brings what it holds).
   */
  router.get('/:projectId/files', async (req, res) => {
    const { s, project, access } = await projectFor(res, req.params.projectId, false)
    const trash = req.query.corbeille === 'true'
    if (trash && !canEditFiles(access)) throw new HttpError(403, 'forbidden')
    await ensureDefaultFolders(project)
    const [folders, files, people] = await Promise.all([
      folderRows(db, project.id),
      db
        .select()
        .from(schema.projectFile)
        .where(eq(schema.projectFile.projectId, project.id))
        .orderBy(asc(schema.projectFile.name)),
      names(s.organizationId),
    ])
    const tree = treeOf(folders)
    const visible = visibleTo(access, tree)

    if (trash) {
      res.json({
        folders: folders
          .filter((folder) => folder.deletedAt && isLive(tree, folder.parentId))
          .map((folder) => folderView(folder, people)),
        files: files
          .filter((file) => file.deletedAt && isLive(tree, file.folderId))
          .map((file) => fileView(file, people)),
      })
      return
    }
    res.json({
      folders: folders
        .filter((folder) => isLive(tree, folder.id) && visible(folder.id))
        .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
        .map((folder) => folderView(folder, people)),
      files: files
        .filter((file) => !file.deletedAt && isLive(tree, file.folderId) && visible(file.folderId))
        .map((file) => fileView(file, people)),
      // What the page checks before sending, to say no without uploading for nothing.
      limits: { maxFileBytes: fileMaxBytes },
    })
  })

  /**
   * Takes an upload's bytes into `.envois/` (size limit), reads its real type, and
   * runs it through the antivirus: an infected file is refused and logged. The
   * caller moves it into place, and removes the upload in any case.
   */
  async function receive(
    req: Request,
    res: Response,
    s: Scope,
    project: Project,
    { name: fileName, type }: { name: string; type: string | undefined },
  ) {
    const declared = Number(req.get('content-length'))
    if (declared > fileMaxBytes) throw new HttpError(413, 'file_too_large')
    const dir = await filesDir(project)
    const upload = uploadKey(dir, randomUUID())
    let written
    try {
      written = await storage.write(upload, req, { maxBytes: fileMaxBytes })
    } catch (error) {
      await storage.remove(upload)
      if (error instanceof FileTooLargeError) throw new HttpError(413, 'file_too_large')
      throw error
    }
    try {
      const contentType = storedContentType(mediaType(type), await firstBytes(upload))
      let verdict
      try {
        verdict = await scanner.scan(await storage.read(upload))
      } catch (error) {
        console.error('antivirus unavailable', error)
        throw new HttpError(503, 'antivirus_unavailable')
      }
      if (!verdict.clean) {
        await audit({
          action: 'file.rejected',
          organizationId: s.organizationId,
          actorId: s.userId,
          actorEmail: sessionOf(res).user.email,
          targetType: 'project',
          targetId: project.id,
          metadata: {
            name: fileName,
            signature: verdict.signature,
            size: written.size,
            sha256: written.sha256,
          },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        })
        throw new HttpError(422, 'file_infected')
      }
      return { dir, upload, written, contentType }
    } catch (error) {
      await storage.remove(upload)
      throw error
    }
  }

  /**
   * A new version of one file, whatever the name of what is sent ("Déposer une
   * nouvelle version…"): the file keeps its name and place.
   */
  router.post('/:projectId/files/:fileId/versions', async (req, res) => {
    const query = parseBody(z.object({ name, type: z.string().max(200).optional() }), req.query)
    if (!req.is('application/octet-stream')) throw new HttpError(415, 'unsupported_media_type')
    const { s, project } = await projectFor(res, req.params.projectId, true)
    const file = await loadFile(project.id, req.params.fileId)
    if (file.deletedAt) throw new HttpError(404, 'not_found')
    // The name of what was picked tells a program, even if the file keeps its own.
    const sentName = cleanName(query.name)
    if (isBlockedFileName(sentName) || isBlockedFileName(file.name)) {
      throw new HttpError(400, 'blocked_file_type')
    }
    const { dir, upload, written, contentType } = await receive(req, res, s, project, {
      name: sentName,
      type: query.type,
    })
    try {
      const updated = await withMoves((m) =>
        db.transaction(async (tx) => {
          await lockProject(tx, project.id)
          const [fresh] = await tx
            .select()
            .from(schema.projectFile)
            .where(eq(schema.projectFile.id, file.id))
          if (!fresh || fresh.deletedAt) throw new HttpError(404, 'not_found')
          const tree = treeOf(await folderRows(tx, project.id))
          return newVersion(tx, m, {
            dir,
            tree,
            file: fresh,
            upload,
            written,
            contentType,
            userId: s.userId,
          })
        }),
      )
      notify(s, project.id)
      res.status(201).json({ ...fileView(updated, await names(s.organizationId)), replaced: true })
    } finally {
      await storage.remove(upload)
    }
  })

  /**
   * Puts an upload in place in a folder, under the project's lock: a new file, or
   * a new version of the file of that name already there.
   */
  async function place(
    tx: Tx,
    m: ReturnType<typeof moves>,
    {
      project,
      dir,
      folderId,
      fileName,
      upload,
      written,
      contentType,
      userId,
    }: {
      project: Project
      dir: string
      folderId: string | null
      fileName: string
      upload: string
      written: { size: number; sha256: string }
      contentType: string
      userId: string
    },
  ): Promise<{ file: FileRow; replaced: boolean }> {
    const tree = treeOf(await folderRows(tx, project.id))
    checkPlace(tree, folderId)
    const [existing] = await tx
      .select()
      .from(schema.projectFile)
      .where(
        and(
          eq(schema.projectFile.projectId, project.id),
          folderId
            ? eq(schema.projectFile.folderId, folderId)
            : isNull(schema.projectFile.folderId),
          isNull(schema.projectFile.deletedAt),
          sql`lower(${schema.projectFile.name}) = lower(${fileName})`,
        ),
      )
      .limit(1)

    if (existing) {
      const file = await newVersion(tx, m, {
        dir,
        tree,
        file: existing,
        upload,
        written,
        contentType,
        userId,
      })
      return { file, replaced: true }
    }

    const folderNames = (await namesAt(tx, project.id, folderId)).filter((taken) =>
      sameName(taken, fileName),
    )
    if (folderNames.length > 0) throw new HttpError(409, 'name_taken')
    const fileId = randomUUID()
    await m.move(
      upload,
      storageKey(dir, tree, { id: fileId, folderId, name: fileName, deletedAt: null }),
    )
    const [file] = await tx
      .insert(schema.projectFile)
      .values({
        id: fileId,
        organizationId: project.organizationId,
        projectId: project.id,
        folderId,
        name: fileName,
        size: written.size,
        contentType,
        createdBy: userId,
        updatedBy: userId,
      })
      .returning()
    await tx.insert(schema.fileVersion).values({
      organizationId: project.organizationId,
      projectId: project.id,
      fileId,
      number: 1,
      name: fileName,
      size: written.size,
      contentType,
      sha256: written.sha256,
      uploadedBy: userId,
    })
    return { file: file!, replaced: false }
  }

  /**
   * Upload: the raw bytes in the body (sent as application/octet-stream, so no
   * body parser touches them), the name, folder and type in the query. A file of
   * the same name at that place gets a new version; the previous one is kept.
   */
  router.post('/:projectId/files', async (req, res) => {
    const query = parseBody(
      z.object({ name, folderId: id.optional(), type: z.string().max(200).optional() }),
      req.query,
    )
    // Raw bytes only: a form or a text body (what another site can send without
    // asking the browser first) never reaches the storage.
    if (!req.is('application/octet-stream')) throw new HttpError(415, 'unsupported_media_type')
    const { s, project } = await projectFor(res, req.params.projectId, true)
    const fileName = cleanName(query.name)
    if (isBlockedFileName(fileName)) throw new HttpError(400, 'blocked_file_type')
    const folderId = query.folderId ?? null

    const { dir, upload, written, contentType } = await receive(req, res, s, project, {
      name: fileName,
      type: query.type,
    })
    try {
      const result = await withMoves((m) =>
        db.transaction(async (tx) => {
          await lockProject(tx, project.id)
          return place(tx, m, {
            project,
            dir,
            folderId,
            fileName,
            upload,
            written,
            contentType,
            userId: s.userId,
          })
        }),
      )
      notify(s, project.id)
      res.status(201).json({
        ...fileView(result.file, await names(s.organizationId)),
        replaced: result.replaced,
      })
    } finally {
      await storage.remove(upload)
    }
  })

  /** The contents: shown in the page for images and PDF, downloaded otherwise. */
  router.get('/:projectId/files/:fileId/content', async (req, res) => {
    const { project, access } = await projectFor(res, req.params.projectId, false)
    const file = await loadFile(project.id, req.params.fileId)
    const tree = treeOf(await folderRows(db, project.id))
    const seen = file.deletedAt
      ? canEditFiles(access)
      : isLive(tree, file.folderId) && visibleTo(access, tree)(file.folderId)
    if (!seen) {
      throw new HttpError(404, 'not_found')
    }
    if (!project.filesDir) throw new HttpError(404, 'not_found')
    serve(res, await storage.read(storageKey(project.filesDir, tree, file)), {
      ...file,
      download: req.query.download === 'true',
    })
  })

  /** A file's versions, newest first: for whoever sees all the files (not guests). */
  router.get('/:projectId/files/:fileId/versions', async (req, res) => {
    const { s, project, access } = await projectFor(res, req.params.projectId, false)
    if (!seesAllFiles(access)) throw new HttpError(403, 'forbidden')
    const file = await loadFile(project.id, req.params.fileId)
    if (file.deletedAt) throw new HttpError(404, 'not_found')
    const [versions, people] = await Promise.all([
      db
        .select()
        .from(schema.fileVersion)
        .where(eq(schema.fileVersion.fileId, file.id))
        .orderBy(desc(schema.fileVersion.number)),
      names(s.organizationId),
    ])
    res.json({
      versions: versions.map((version) => ({
        number: version.number,
        size: version.size,
        contentType: version.contentType,
        uploadedByName: version.uploadedBy ? (people.get(version.uploadedBy) ?? null) : null,
        createdAt: version.createdAt,
        current: version.number === file.version,
      })),
    })
  })

  async function loadVersion(file: FileRow, number: string) {
    const parsed = Number(number)
    if (!Number.isInteger(parsed) || parsed < 1) throw new HttpError(404, 'not_found')
    const [version] = await db
      .select()
      .from(schema.fileVersion)
      .where(and(eq(schema.fileVersion.fileId, file.id), eq(schema.fileVersion.number, parsed)))
      .limit(1)
    if (!version) throw new HttpError(404, 'not_found')
    return version
  }

  /** Where a version's bytes are: the file itself for the current one, .versions otherwise. */
  function versionLocation(
    dir: string,
    tree: Map<string, FolderNode>,
    file: FileRow,
    version: { number: number; name: string },
  ) {
    return version.number === file.version
      ? storageKey(dir, tree, file)
      : versionKey(dir, file.id, version.number, version.name)
  }

  router.get('/:projectId/files/:fileId/versions/:number/content', async (req, res) => {
    const { project, access } = await projectFor(res, req.params.projectId, false)
    if (!seesAllFiles(access)) throw new HttpError(403, 'forbidden')
    const file = await loadFile(project.id, req.params.fileId)
    if (file.deletedAt || !project.filesDir) throw new HttpError(404, 'not_found')
    const version = await loadVersion(file, req.params.number)
    const tree = treeOf(await folderRows(db, project.id))
    serve(res, await storage.read(versionLocation(project.filesDir, tree, file, version)), {
      name: file.name,
      size: version.size,
      contentType: version.contentType,
      download: req.query.download === 'true',
    })
  })

  /**
   * A document of reference as a version of the cahier des charges saw it: that version of
   * the file, even replaced since, or in the trash. For whoever reads the documents.
   */
  router.get('/:projectId/spec/versions/:versionId/files/:fileId/content', async (req, res) => {
    const { project, access } = await projectFor(res, req.params.projectId, false)
    const { versionId, fileId } = req.params
    if (!canReadDocuments(access) || !UUID.test(versionId) || !UUID.test(fileId)) {
      throw new HttpError(404, 'not_found')
    }
    const [held] = await db
      .select({ number: schema.documentVersionFile.fileVersion })
      .from(schema.documentVersionFile)
      .where(
        and(
          eq(schema.documentVersionFile.versionId, versionId),
          eq(schema.documentVersionFile.fileId, fileId),
          eq(schema.documentVersionFile.projectId, project.id),
        ),
      )
      .limit(1)
    if (!held) throw new HttpError(404, 'not_found')
    const file = await loadFile(project.id, fileId)
    if (!project.filesDir) throw new HttpError(404, 'not_found')
    const version = await loadVersion(file, String(held.number))
    const tree = treeOf(await folderRows(db, project.id))
    serve(res, await storage.read(versionLocation(project.filesDir, tree, file, version)), {
      name: version.name,
      size: version.size,
      contentType: version.contentType,
      download: req.query.download === 'true',
    })
  })

  /**
   * Brings back an old version: its contents become a new version on top, so
   * nothing is lost, the version it replaces included.
   */
  router.post('/:projectId/files/:fileId/versions/:number/restore', async (req, res) => {
    const { s, project } = await projectFor(res, req.params.projectId, true)
    const file = await loadFile(project.id, req.params.fileId)
    if (file.deletedAt) throw new HttpError(404, 'not_found')
    const version = await loadVersion(file, req.params.number)
    if (version.number === file.version) throw new HttpError(409, 'already_current')
    const dir = await filesDir(project)
    const upload = uploadKey(dir, randomUUID())
    try {
      const restored = await withMoves((m) =>
        audited(req, res, s, async (tx) => {
          await lockProject(tx, project.id)
          // Read again under the lock: another change may have come first.
          const [fresh] = await tx
            .select()
            .from(schema.projectFile)
            .where(eq(schema.projectFile.id, file.id))
          if (!fresh || fresh.deletedAt) throw new HttpError(404, 'not_found')
          const tree = treeOf(await folderRows(tx, project.id))
          const written = await storage.write(
            upload,
            await storage.read(versionLocation(dir, tree, fresh, version)),
          )
          const row = await newVersion(tx, m, {
            dir,
            tree,
            file: fresh,
            upload,
            written,
            contentType: version.contentType,
            userId: s.userId,
          })
          return {
            result: row,
            entry: {
              action: 'file.version_restored',
              targetType: 'project',
              targetId: project.id,
              metadata: { fileId: file.id, name: file.name, from: version.number, to: row.version },
            },
          }
        }),
      )
      notify(s, project.id)
      res.json(fileView(restored, await names(s.organizationId)))
    } finally {
      await storage.remove(upload)
    }
  })

  /** Sends a file's bytes with the headers that keep them inert (ADR 0006, 12). */
  function serve(
    res: Response,
    content: NodeJS.ReadableStream,
    file: { name: string; size: number; contentType: string; download: boolean },
  ) {
    const inline = canPreview(file.contentType) && !file.download
    const pdf = file.contentType === 'application/pdf'
    res.set({
      'Content-Type': inline ? file.contentType : 'application/octet-stream',
      'Content-Length': String(file.size),
      'Content-Disposition': contentDisposition(inline ? 'inline' : 'attachment', file.name),
      'X-Content-Type-Options': 'nosniff',
      // Nothing in a file runs: no scripts, no requests, even if a type was wrong.
      // Shown only inside Ariane's own pages; an image also opens in a sandbox (the
      // browser's PDF viewer does not work in one, and runs no page script anyway).
      'Content-Security-Policy': `default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; object-src 'self'; frame-ancestors 'self'${pdf ? '' : '; sandbox'}`,
      // Other sites cannot embed it, even with the visitor's session.
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'private, no-cache',
    })
    content.pipe(res)
  }

  /** Renames a file or moves it to another folder. */
  router.patch('/:projectId/files/:fileId', async (req, res) => {
    const body = parseBody(z.object({ name, folderId: id.nullable() }).partial(), req.body)
    const { s, project } = await projectFor(res, req.params.projectId, true)
    const file = await loadFile(project.id, req.params.fileId)
    if (file.deletedAt) throw new HttpError(404, 'not_found')
    const dir = await filesDir(project)
    const nextName = body.name !== undefined ? cleanName(body.name) : file.name
    const nextFolder = body.folderId !== undefined ? body.folderId : file.folderId

    const updated = await withMoves((m) =>
      db.transaction(async (tx) => {
        await lockProject(tx, project.id)
        const tree = treeOf(await folderRows(tx, project.id))
        checkPlace(tree, nextFolder)
        const taken = await namesAt(tx, project.id, nextFolder, file.id)
        if (taken.some((other) => sameName(other, nextName))) throw new HttpError(409, 'name_taken')
        await m.move(
          storageKey(dir, tree, file),
          storageKey(dir, tree, { ...file, name: nextName, folderId: nextFolder }),
        )
        const [row] = await tx
          .update(schema.projectFile)
          .set({ name: nextName, folderId: nextFolder, updatedBy: s.userId, updatedAt: new Date() })
          .where(eq(schema.projectFile.id, file.id))
          .returning()
        return row!
      }),
    )
    notify(s, project.id)
    res.json(fileView(updated, await names(s.organizationId)))
  })

  /** To the trash: out of the tree, restorable for TRASH_RETENTION_DAYS. */
  router.delete('/:projectId/files/:fileId', async (req, res) => {
    const { s, project } = await projectFor(res, req.params.projectId, true)
    const file = await loadFile(project.id, req.params.fileId)
    if (file.deletedAt) throw new HttpError(404, 'not_found')
    const dir = await filesDir(project)
    await withMoves((m) =>
      audited(req, res, s, async (tx) => {
        await lockProject(tx, project.id)
        const tree = treeOf(await folderRows(tx, project.id))
        const now = new Date()
        await m.move(
          storageKey(dir, tree, file),
          storageKey(dir, tree, { ...file, deletedAt: now }),
        )
        await tx
          .update(schema.projectFile)
          .set({ deletedAt: now, deletedBy: s.userId })
          .where(eq(schema.projectFile.id, file.id))
        return {
          result: undefined,
          entry: {
            action: 'file.trashed',
            targetType: 'project',
            targetId: project.id,
            metadata: { fileId: file.id, name: file.name, folderId: file.folderId },
          },
        }
      }),
    )
    notify(s, project.id)
    res.status(204).end()
  })

  /** Back from the trash, to its folder if it is still there (else the root), renamed if taken. */
  router.post('/:projectId/files/:fileId/restore', async (req, res) => {
    const { s, project } = await projectFor(res, req.params.projectId, true)
    const file = await loadFile(project.id, req.params.fileId)
    if (!file.deletedAt) throw new HttpError(404, 'not_found')
    const dir = await filesDir(project)
    const restored = await withMoves((m) =>
      audited(req, res, s, async (tx) => {
        await lockProject(tx, project.id)
        const tree = treeOf(await folderRows(tx, project.id))
        const folderId = isLive(tree, file.folderId) ? file.folderId : null
        const fileName = freeName(file.name, await namesAt(tx, project.id, folderId))
        await m.move(
          storageKey(dir, tree, file),
          storageKey(dir, tree, { ...file, folderId, name: fileName, deletedAt: null }),
        )
        const [row] = await tx
          .update(schema.projectFile)
          .set({ deletedAt: null, deletedBy: null, folderId, name: fileName })
          .where(eq(schema.projectFile.id, file.id))
          .returning()
        return {
          result: row!,
          entry: {
            action: 'file.restored',
            targetType: 'project',
            targetId: project.id,
            metadata: { fileId: file.id, name: fileName, folderId },
          },
        }
      }),
    )
    notify(s, project.id)
    res.json(fileView(restored, await names(s.organizationId)))
  })

  // Files linked to something of the project: a task (ADR 0006, decision 18), the
  // cahier des charges (ADR 0008, decision 11). The file stays a file of the project.

  /** What files are linked to. */
  interface LinkTarget<T extends { id: string }> {
    /** The routes' base, under /:projectId. */
    path: string
    /** 404 if it is not there, or not for this caller. */
    load: (project: Project, access: ProjectAccess, params: Request['params']) => Promise<T>
    /** The linked files not in the trash, first linked first. */
    linked: (targetId: string) => Promise<{ file: FileRow }[]>
    link: (
      executor: Database | Tx,
      values: {
        organizationId: string
        projectId: string
        targetId: string
        fileId: string
        addedBy: string
      },
    ) => Promise<unknown>
    unlink: (targetId: string, fileId: string) => Promise<unknown>
    /** Where a file dropped on it is kept (made when needed, under the project's lock). */
    folder: (tx: Tx, project: Project, target: T, userId: string) => Promise<string>
  }

  function registerLinkedFiles<T extends { id: string }>(target: LinkTarget<T>) {
    const base = `/:projectId/${target.path}`

    /** The linked files the caller sees (a guest: those in Livrables). */
    router.get(`${base}/files`, async (req: Request, res) => {
      const { s, project, access } = await projectFor(res, String(req.params.projectId), false)
      const found = await target.load(project, access, req.params)
      const [rows, folders, people] = await Promise.all([
        target.linked(found.id),
        folderRows(db, project.id),
        names(s.organizationId),
      ])
      const tree = treeOf(folders)
      const visible = visibleTo(access, tree)
      res.json({
        files: rows
          .map((row) => row.file)
          .filter((file) => isLive(tree, file.folderId) && visible(file.folderId))
          .map((file) => fileView(file, people)),
      })
    })

    /** Links a file of the project (it stays where it is). */
    router.post(`${base}/files`, async (req: Request, res) => {
      const body = parseBody(z.object({ fileId: id }), req.body)
      const { s, project, access } = await projectFor(res, String(req.params.projectId), true)
      const found = await target.load(project, access, req.params)
      const file = await loadFile(project.id, body.fileId)
      if (file.deletedAt) throw new HttpError(404, 'not_found')
      await target.link(db, {
        organizationId: project.organizationId,
        projectId: project.id,
        targetId: found.id,
        fileId: file.id,
        addedBy: s.userId,
      })
      notify(s, project.id)
      res.status(201).json(fileView(file, await names(s.organizationId)))
    })

    /** Unlinks a file; it stays in the project. */
    router.delete(`${base}/files/:fileId`, async (req: Request, res) => {
      const { s, project, access } = await projectFor(res, String(req.params.projectId), true)
      const found = await target.load(project, access, req.params)
      const fileId = String(req.params.fileId)
      if (!UUID.test(fileId)) throw new HttpError(404, 'not_found')
      await target.unlink(found.id, fileId)
      notify(s, project.id)
      res.status(204).end()
    })

    /**
     * A file dropped on it: kept in its folder, then linked. Same checks as any upload;
     * a file of that name already there gets a new version.
     */
    router.post(`${base}/files/upload`, async (req: Request, res) => {
      const query = parseBody(z.object({ name, type: z.string().max(200).optional() }), req.query)
      if (!req.is('application/octet-stream')) throw new HttpError(415, 'unsupported_media_type')
      const { s, project, access } = await projectFor(res, String(req.params.projectId), true)
      const found = await target.load(project, access, req.params)
      const fileName = cleanName(query.name)
      if (isBlockedFileName(fileName)) throw new HttpError(400, 'blocked_file_type')
      await ensureDefaultFolders(project)
      const { dir, upload, written, contentType } = await receive(req, res, s, project, {
        name: fileName,
        type: query.type,
      })
      try {
        const result = await withMoves((m) =>
          db.transaction(async (tx) => {
            await lockProject(tx, project.id)
            const folderId = await target.folder(tx, project, found, s.userId)
            const placed = await place(tx, m, {
              project,
              dir,
              folderId,
              fileName,
              upload,
              written,
              contentType,
              userId: s.userId,
            })
            await target.link(tx, {
              organizationId: project.organizationId,
              projectId: project.id,
              targetId: found.id,
              fileId: placed.file.id,
              addedBy: s.userId,
            })
            return placed
          }),
        )
        notify(s, project.id)
        res.status(201).json({
          ...fileView(result.file, await names(s.organizationId)),
          replaced: result.replaced,
        })
      } finally {
        await storage.remove(upload)
      }
    })
  }

  registerLinkedFiles<TaskRow>({
    path: 'tasks/:taskId',
    async load(project, _access, params) {
      const taskId = String(params.taskId)
      if (!UUID.test(taskId)) throw new HttpError(404, 'not_found')
      const [task] = await db
        .select()
        .from(schema.task)
        .where(
          and(
            eq(schema.task.id, taskId),
            eq(schema.task.projectId, project.id),
            isNull(schema.task.deletedAt),
          ),
        )
        .limit(1)
      if (!task) throw new HttpError(404, 'not_found')
      return task
    },
    linked: (taskId) =>
      db
        .select({ file: schema.projectFile })
        .from(schema.taskFile)
        .innerJoin(schema.projectFile, eq(schema.projectFile.id, schema.taskFile.fileId))
        .where(and(eq(schema.taskFile.taskId, taskId), isNull(schema.projectFile.deletedAt)))
        .orderBy(asc(schema.taskFile.addedAt)),
    link: (executor, { targetId, ...values }) =>
      executor
        .insert(schema.taskFile)
        .values({ ...values, taskId: targetId })
        .onConflictDoNothing(),
    unlink: (taskId, fileId) =>
      db
        .delete(schema.taskFile)
        .where(and(eq(schema.taskFile.taskId, taskId), eq(schema.taskFile.fileId, fileId))),
    folder: taskFolder,
  })

  // The documents that go with the cahier des charges: a call for tenders, the client's own.
  registerLinkedFiles({
    path: 'spec',
    async load(project, access) {
      // Who may not read the documents does not learn that there is one.
      if (!canReadDocuments(access)) throw new HttpError(404, 'not_found')
      const [spec] = await db
        .select({ id: schema.document.id })
        .from(schema.document)
        .where(and(eq(schema.document.projectId, project.id), eq(schema.document.kind, 'spec')))
      if (!spec) throw new HttpError(404, 'not_found')
      return spec
    },
    linked: (documentId) =>
      db
        .select({ file: schema.projectFile })
        .from(schema.documentFile)
        .innerJoin(schema.projectFile, eq(schema.projectFile.id, schema.documentFile.fileId))
        .where(
          and(eq(schema.documentFile.documentId, documentId), isNull(schema.projectFile.deletedAt)),
        )
        .orderBy(asc(schema.documentFile.addedAt)),
    link: (executor, { targetId, ...values }) =>
      executor
        .insert(schema.documentFile)
        .values({ ...values, documentId: targetId })
        .onConflictDoNothing(),
    unlink: (documentId, fileId) =>
      db
        .delete(schema.documentFile)
        .where(
          and(
            eq(schema.documentFile.documentId, documentId),
            eq(schema.documentFile.fileId, fileId),
          ),
        ),
    // The default folder « Cahier des charges », which never goes to the trash.
    async folder(tx, project) {
      const [folder] = await tx
        .select({ id: schema.projectFolder.id })
        .from(schema.projectFolder)
        .where(
          and(
            eq(schema.projectFolder.projectId, project.id),
            eq(schema.projectFolder.kind, 'spec'),
          ),
        )
      return folder!.id
    },
  })

  /** The task's own folder under "Tâches", made when first needed (under the project's lock). */
  async function taskFolder(tx: Tx, project: Project, task: TaskRow, userId: string) {
    const tree = treeOf(await folderRows(tx, project.id))
    if (task.folderId && isLive(tree, task.folderId)) return task.folderId
    let root = [...tree.values()].find((folder) => folder.kind === TASKS_FOLDER.kind)
    if (!root) {
      const [created] = await tx
        .insert(schema.projectFolder)
        .values({
          organizationId: project.organizationId,
          projectId: project.id,
          name: freeName(TASKS_FOLDER.name, await namesAt(tx, project.id, null)),
          kind: TASKS_FOLDER.kind,
          createdBy: userId,
        })
        .returning()
      root = created!
    }
    const [folder] = await tx
      .insert(schema.projectFolder)
      .values({
        organizationId: project.organizationId,
        projectId: project.id,
        parentId: root.id,
        name: freeName(
          taskFolderName(taskKey(project.code, task.number), task.title),
          await namesAt(tx, project.id, root.id),
        ),
        createdBy: userId,
      })
      .returning()
    await tx.update(schema.task).set({ folderId: folder!.id }).where(eq(schema.task.id, task.id))
    return folder!.id
  }

  /**
   * A file dropped as the proof of a criterion ("Ajouter une preuve" → "Déposer
   * un fichier"): kept in "Preuves/<phase>" (made when first needed), then the
   * criterion is checked with it. Same checks as any upload.
   */
  router.post('/:projectId/phases/:phaseId/criteria/:criterionId/evidence', async (req, res) => {
    const query = parseBody(z.object({ name, type: z.string().max(200).optional() }), req.query)
    if (!req.is('application/octet-stream')) throw new HttpError(415, 'unsupported_media_type')
    const { s, project } = await projectFor(res, req.params.projectId, true)
    if (!UUID.test(req.params.phaseId) || !UUID.test(req.params.criterionId)) {
      throw new HttpError(404, 'not_found')
    }
    const [found] = await db
      .select({ phase: schema.projectPhase, criterion: schema.phaseCriterion })
      .from(schema.phaseCriterion)
      .innerJoin(schema.projectPhase, eq(schema.projectPhase.id, schema.phaseCriterion.phaseId))
      .where(
        and(
          eq(schema.phaseCriterion.id, req.params.criterionId),
          eq(schema.phaseCriterion.phaseId, req.params.phaseId),
          eq(schema.projectPhase.projectId, project.id),
        ),
      )
      .limit(1)
    if (!found) throw new HttpError(404, 'not_found')
    if (found.phase.status === 'done') throw new HttpError(409, 'phase_locked')
    const fileName = cleanName(query.name)
    if (isBlockedFileName(fileName)) throw new HttpError(400, 'blocked_file_type')
    await ensureDefaultFolders(project)
    const { dir, upload, written, contentType } = await receive(req, res, s, project, {
      name: fileName,
      type: query.type,
    })
    try {
      const file = await withMoves((m) =>
        db.transaction(async (tx) => {
          await lockProject(tx, project.id)
          const folderId = await proofsFolder(tx, project, found.phase.name, s.userId)
          const placed = await place(tx, m, {
            project,
            dir,
            folderId,
            fileName,
            upload,
            written,
            contentType,
            userId: s.userId,
          })
          await tx
            .update(schema.phaseCriterion)
            .set({
              status: 'checked',
              checkedByTasks: false,
              waivedReason: null,
              resolvedBy: s.userId,
              resolvedAt: new Date(),
              evidenceFileId: placed.file.id,
              evidenceUrl: null,
              evidenceTitle: null,
            })
            .where(eq(schema.phaseCriterion.id, found.criterion.id))
          return placed.file
        }),
      )
      notify(s, project.id)
      res.status(201).json(fileView(file, await names(s.organizationId)))
    } finally {
      await storage.remove(upload)
    }
  })

  /** "Preuves/<phase name>", each made when first needed (under the project's lock). */
  async function proofsFolder(tx: Tx, project: Project, phaseName: string, userId: string) {
    const tree = treeOf(await folderRows(tx, project.id))
    const live = [...tree.values()].filter((folder) => isLive(tree, folder.id))
    let root = live.find((folder) => folder.kind === PROOFS_FOLDER.kind)
    if (!root) {
      const [created] = await tx
        .insert(schema.projectFolder)
        .values({
          organizationId: project.organizationId,
          projectId: project.id,
          name: freeName(PROOFS_FOLDER.name, await namesAt(tx, project.id, null)),
          kind: PROOFS_FOLDER.kind,
          createdBy: userId,
        })
        .returning()
      root = created!
    }
    const name = cleanFileName(phaseName) ?? 'Phase'
    const existing = live.find(
      (folder) => folder.parentId === root.id && sameName(folder.name, name),
    )
    if (existing) return existing.id
    const [folder] = await tx
      .insert(schema.projectFolder)
      .values({
        organizationId: project.organizationId,
        projectId: project.id,
        parentId: root.id,
        name: freeName(name, await namesAt(tx, project.id, root.id)),
        createdBy: userId,
      })
      .returning()
    return folder!.id
  }

  // Folders

  router.post('/:projectId/folders', async (req, res) => {
    const body = parseBody(z.object({ name, parentId: id.nullable().default(null) }), req.body)
    const { s, project } = await projectFor(res, req.params.projectId, true)
    const folderName = cleanName(body.name)
    await ensureDefaultFolders(project)
    const folder = await db.transaction(async (tx) => {
      await lockProject(tx, project.id)
      const tree = treeOf(await folderRows(tx, project.id))
      checkPlace(tree, body.parentId)
      if (folderDepth(tree, body.parentId) + 1 > MAX_FOLDER_DEPTH)
        throw new HttpError(400, 'too_deep')
      const taken = await namesAt(tx, project.id, body.parentId)
      if (taken.some((other) => sameName(other, folderName))) throw new HttpError(409, 'name_taken')
      // Nothing on the storage yet: a folder appears there with its first file.
      const [row] = await tx
        .insert(schema.projectFolder)
        .values({
          organizationId: project.organizationId,
          projectId: project.id,
          parentId: body.parentId,
          name: folderName,
          createdBy: s.userId,
        })
        .returning()
      return row!
    })
    notify(s, project.id)
    res.status(201).json(folderView(folder, new Map()))
  })

  /** Renames a folder or moves it, with everything it holds. */
  router.patch('/:projectId/folders/:folderId', async (req, res) => {
    const body = parseBody(z.object({ name, parentId: id.nullable() }).partial(), req.body)
    const { s, project } = await projectFor(res, req.params.projectId, true)
    const folder = await loadFolder(project.id, req.params.folderId)
    if (folder.deletedAt) throw new HttpError(404, 'not_found')
    const dir = await filesDir(project)
    const nextName = body.name !== undefined ? cleanName(body.name) : folder.name
    const nextParent = body.parentId !== undefined ? body.parentId : folder.parentId

    const updated = await withMoves((m) =>
      db.transaction(async (tx) => {
        await lockProject(tx, project.id)
        const tree = treeOf(await folderRows(tx, project.id))
        checkPlace(tree, nextParent)
        const inside = subtreeIds(tree.values(), folder.id)
        if (nextParent && inside.has(nextParent)) throw new HttpError(400, 'folder_into_itself')
        // The deepest folder it holds, once moved, stays within MAX_FOLDER_DEPTH.
        const height = Math.max(
          ...[...inside].map((id) => folderDepth(tree, id) - folderDepth(tree, folder.id) + 1),
        )
        if (folderDepth(tree, nextParent) + height > MAX_FOLDER_DEPTH)
          throw new HttpError(400, 'too_deep')
        const taken = await namesAt(tx, project.id, nextParent, folder.id)
        if (taken.some((other) => sameName(other, nextName))) throw new HttpError(409, 'name_taken')
        // An empty folder is not on the storage: nothing to move then.
        await m.move(
          folderKey(dir, tree, folder),
          folderKey(dir, tree, { ...folder, name: nextName, parentId: nextParent }),
          { optional: true },
        )
        const [row] = await tx
          .update(schema.projectFolder)
          .set({ name: nextName, parentId: nextParent })
          .where(eq(schema.projectFolder.id, folder.id))
          .returning()
        return row!
      }),
    )
    notify(s, project.id)
    res.json(folderView(updated, new Map()))
  })

  /** To the trash with what it holds. The default folders stay. */
  router.delete('/:projectId/folders/:folderId', async (req, res) => {
    const { s, project } = await projectFor(res, req.params.projectId, true)
    const folder = await loadFolder(project.id, req.params.folderId)
    if (folder.deletedAt) throw new HttpError(404, 'not_found')
    if (folder.kind) throw new HttpError(409, 'default_folder')
    const dir = await filesDir(project)
    await withMoves((m) =>
      audited(req, res, s, async (tx) => {
        await lockProject(tx, project.id)
        const tree = treeOf(await folderRows(tx, project.id))
        const now = new Date()
        await m.move(
          folderKey(dir, tree, folder),
          folderKey(dir, tree, { ...folder, deletedAt: now }),
          {
            optional: true,
          },
        )
        await tx
          .update(schema.projectFolder)
          .set({ deletedAt: now, deletedBy: s.userId })
          .where(eq(schema.projectFolder.id, folder.id))
        return {
          result: undefined,
          entry: {
            action: 'folder.trashed',
            targetType: 'project',
            targetId: project.id,
            metadata: { folderId: folder.id, name: folder.name, parentId: folder.parentId },
          },
        }
      }),
    )
    notify(s, project.id)
    res.status(204).end()
  })

  router.post('/:projectId/folders/:folderId/restore', async (req, res) => {
    const { s, project } = await projectFor(res, req.params.projectId, true)
    const folder = await loadFolder(project.id, req.params.folderId)
    if (!folder.deletedAt) throw new HttpError(404, 'not_found')
    const dir = await filesDir(project)
    const restored = await withMoves((m) =>
      audited(req, res, s, async (tx) => {
        await lockProject(tx, project.id)
        const tree = treeOf(await folderRows(tx, project.id))
        const parentId = isLive(tree, folder.parentId) ? folder.parentId : null
        const folderName = freeName(folder.name, await namesAt(tx, project.id, parentId))
        await m.move(
          folderKey(dir, tree, folder),
          folderKey(dir, tree, { ...folder, parentId, name: folderName, deletedAt: null }),
          { optional: true },
        )
        const [row] = await tx
          .update(schema.projectFolder)
          .set({ deletedAt: null, deletedBy: null, parentId, name: folderName })
          .where(eq(schema.projectFolder.id, folder.id))
          .returning()
        return {
          result: row!,
          entry: {
            action: 'folder.restored',
            targetType: 'project',
            targetId: project.id,
            metadata: { folderId: folder.id, name: folderName, parentId },
          },
        }
      }),
    )
    notify(s, project.id)
    res.json(folderView(restored, new Map()))
  })
}

/** A folder's key: the same rules as a file's, the folder standing in for itself. */
function folderKey(
  dir: string,
  tree: Map<string, FolderNode>,
  folder: { id: string; parentId: string | null; name: string; deletedAt: Date | string | null },
) {
  return storageKey(dir, tree, {
    id: folder.id,
    folderId: folder.parentId,
    name: folder.name,
    deletedAt: folder.deletedAt,
  })
}

/** "image/png" from what the browser said, or a neutral type when it said nothing usable. */
function mediaType(declared: string | undefined) {
  const type = declared?.split(';')[0]?.trim().toLowerCase()
  return type && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(type) ? type : 'application/octet-stream'
}

/** `attachment; filename="devis.pdf"; filename*=UTF-8''devis%20%C3%A9t%C3%A9.pdf` */
function contentDisposition(kind: 'inline' | 'attachment', fileName: string) {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
}
