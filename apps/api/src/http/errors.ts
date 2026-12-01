import { StorageMigratingError } from '@repo/db'
import { InvalidKeyError, StorageNotFoundError } from '@repo/storage'
import type { ErrorRequestHandler, RequestHandler } from 'express'
import { z } from 'zod'

/** Error with an HTTP status and a stable, machine-readable code for the client. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code)
  }
}

export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body)
  if (!result.success) throw new HttpError(400, 'invalid_body')
  return result.data
}

/** Express 5 forwards async errors here. */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.code })
    return
  }
  // A path the storage refuses (too long for the disk): the request asked for it.
  if (err instanceof InvalidKeyError) {
    res.status(400).json({ error: 'path_too_long' })
    return
  }
  // Files cannot change while the organization's storage is being moved.
  if (err instanceof StorageMigratingError) {
    res.status(409).json({ error: 'storage_migrating' })
    return
  }
  // The database knows a file the storage no longer holds.
  if (err instanceof StorageNotFoundError) {
    res.status(404).json({ error: 'not_found' })
    return
  }
  // Body parser (express.json, express.raw): the client's mistake, not ours.
  const type = (err as { type?: string }).type
  if (type === 'entity.too.large') {
    res.status(413).json({ error: 'too_large' })
    return
  }
  if (type === 'entity.parse.failed') {
    res.status(400).json({ error: 'invalid_body' })
    return
  }
  console.error(err)
  res.status(500).json({ error: 'internal_error' })
}

export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ error: 'not_found' })
}
