import type { Database } from '@repo/db'
import type { Request, Response } from 'express'
import type { AuditEntry, AuditLogger } from '../audit'
import type { Scope } from './projects'
import { sessionOf } from './session'

export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0]

/** An audit entry as a route writes it: who, where from and which organization are filled in. */
export type Entry = Omit<
  AuditEntry,
  'organizationId' | 'actorId' | 'actorEmail' | 'ipAddress' | 'userAgent'
>

export type Audited = <T>(
  req: Request,
  res: Response,
  s: Scope,
  work: (tx: Tx) => Promise<{ result: T; entry: Entry | Entry[] }>,
) => Promise<T>

/**
 * Runs a sensitive change and its audit entries in one transaction: no change
 * without its trace (ADR 0002). `work` returns the result and the entry, or several
 * (a decision that also closes its gate).
 */
export function createAudited(db: Database, audit: AuditLogger): Audited {
  return (req, res, s, work) =>
    db.transaction(async (tx) => {
      const { result, entry } = await work(tx)
      for (const one of Array.isArray(entry) ? entry : [entry]) {
        await audit(
          {
            ...one,
            organizationId: s.organizationId,
            actorId: s.userId,
            actorEmail: sessionOf(res).user.email,
            ipAddress: req.ip ?? null,
            userAgent: req.get('user-agent') ?? null,
          },
          tx,
        )
      }
      return result
    })
}
