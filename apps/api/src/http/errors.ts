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
  console.error(err)
  res.status(500).json({ error: 'internal_error' })
}

export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ error: 'not_found' })
}
