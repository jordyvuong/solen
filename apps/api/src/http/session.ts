import { fromNodeHeaders } from 'better-auth/node'
import type { Request, RequestHandler } from 'express'
import type { Auth } from '../auth/auth'
import { HttpError } from './errors'

export type Session = NonNullable<Awaited<ReturnType<Auth['api']['getSession']>>>

/** Rejects the request with 401 unless it carries a valid session. */
export function requireSession(auth: Auth): RequestHandler {
  return async (req, res, next) => {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
    if (!session) throw new HttpError(401, 'unauthenticated')
    res.locals.session = session
    next()
  }
}

export function sessionOf(res: { locals: Record<string, unknown> }): Session {
  return res.locals.session as Session
}

export type { Request }
