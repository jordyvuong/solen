import { canExportProject } from '@repo/core'
import type { Database, StorageResolver } from '@repo/db'
import type { Storage } from '@repo/storage'
import type { Response, Router } from 'express'
import type { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { ZipFile } from 'yazl'
import type { Audited } from '../http/audited'
import { contentDisposition } from '../http/content-disposition'
import { HttpError } from '../http/errors'
import { loadProject, type Scope } from '../http/projects'
import { sessionOf } from '../http/session'
import type { LiveReader } from '../http/spec-versions'
import { knownZone } from '../http/time-zone'
import { buildProjectExport, type ExportEntry } from '../project-export'

/** The whole project as one archive (ADR 0013). */
export function registerExportRoutes(
  router: Router,
  {
    db,
    storages,
    scope,
    audited,
    liveDocument,
  }: {
    db: Database
    storages: StorageResolver
    scope: (res: Response) => Promise<Scope>
    audited: Audited
    liveDocument?: LiveReader
  },
) {
  router.get('/:projectId/export', async (req, res) => {
    const s = await scope(res)
    const { project, access } = await loadProject(db, s, req.params.projectId)
    if (!canExportProject(access)) throw new HttpError(403, 'forbidden')
    const storage = await storages.forOrganization(s.organizationId)
    const { user } = sessionOf(res)
    const { name, entries, missing } = await buildProjectExport({
      db,
      storage,
      project,
      timeZone: knownZone(req.query.timeZone),
      exportedBy: user.name,
      liveDocument,
    })
    // Written before the first byte leaves: nothing goes out without its trace.
    await audited(req, res, s, async () => ({
      result: undefined,
      entry: {
        action: 'project.exported',
        targetType: 'project',
        targetId: project.id,
        metadata: { entries: entries.length, missing: missing.length },
      },
    }))
    res.set({
      'Content-Type': 'application/zip',
      'Content-Disposition': contentDisposition('attachment', name),
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cache-Control': 'private, no-store',
    })
    await sendArchive(res, storage, entries)
  })
}

/**
 * Streams the archive: one file of the storage is open at a time, when its turn comes,
 * so its size in memory does not grow with the project's.
 */
async function sendArchive(res: Response, storage: Storage, entries: ExportEntry[]) {
  const zip = new ZipFile()
  let source: Readable | undefined
  // A file that cannot be read cuts the download: a broken archive, never a partial one
  // that looks whole.
  zip.on('error', (error) => {
    console.error('project export failed', error)
    res.destroy()
  })
  for (const entry of entries) {
    if ('text' in entry) {
      zip.addBuffer(Buffer.from(entry.text), entry.path)
      continue
    }
    // Stored as they are: what people upload (PDF, images, video) hardly compresses.
    zip.addReadStreamLazy(entry.path, { mtime: entry.modifiedAt, compress: false }, (done) => {
      storage.read(entry.key).then(
        (stream) => {
          // The reader may have left while the storage was answering.
          if (res.destroyed) return void stream.destroy()
          source = stream
          done(null, stream)
        },
        (error: unknown) => done(error, undefined as never),
      )
    })
  }
  zip.end()
  try {
    await pipeline(zip.outputStream, res)
  } catch {
    // The reader left, or the archive broke: nothing more to read.
    source?.destroy()
  }
}
