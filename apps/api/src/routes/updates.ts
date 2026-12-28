import { canManageOrganization, type OrgRole } from '@repo/core'
import type { Database } from '@repo/db'
import { Router, type Response } from 'express'
import { HttpError } from '../http/errors'
import { activeRole, sessionOf } from '../http/session'
import type { Releases } from '../releases'

/** The notes of the running version for everyone; the versions to install, for administrators. */
export function updatesRouter({ db, releases }: { db: Database; releases: Releases }) {
  const router = Router()

  const isAdmin = (role: OrgRole) => canManageOrganization(role)
  const roleOf = async (res: Response) => (await activeRole(db, sessionOf(res))).role

  async function view(role: OrgRole, force = false) {
    const { version, notes } = releases.installed
    return {
      current: {
        version,
        // What to do before updating concerns whoever installs.
        notes: notes && !isAdmin(role) ? { ...notes, breaking: [] } : notes,
      },
      check: isAdmin(role) ? await releases.check({ force }) : null,
    }
  }

  router.get('/', async (_req, res) => {
    res.json(await view(await roleOf(res)))
  })

  router.post('/check', async (_req, res) => {
    const role = await roleOf(res)
    if (!isAdmin(role)) throw new HttpError(403, 'forbidden')
    res.json(await view(role, true))
  })

  return router
}
