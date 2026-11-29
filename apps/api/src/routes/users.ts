import { AVATAR_MAX_BYTES, sniffAvatarType } from '@repo/core'
import { schema, type Database } from '@repo/db'
import { and, eq } from 'drizzle-orm'
import { fromNodeHeaders } from 'better-auth/node'
import express, { Router, type Request } from 'express'
import type { Auth } from '../auth/auth'
import { HttpError } from '../http/errors'
import { activeRole, sessionOf } from '../http/session'

/** Profile photos, small enough for the database. Behind requireSession (app.ts). */
export function usersRouter({ auth, db }: { auth: Auth; db: Database }) {
  const router = Router()

  /**
   * `user.image` through Better Auth: the session it caches in Redis follows, so
   * the new photo shows without signing in again.
   */
  async function setImage(req: Request, image: string | null) {
    await auth.api.updateUser({ body: { image }, headers: fromNodeHeaders(req.headers) })
  }

  /**
   * The signed-in user's photo, sent as the raw image (cropped and shrunk by the
   * browser). Its type is read from its first bytes; anything else is refused.
   */
  router.put(
    '/me/avatar',
    express.raw({ type: () => true, limit: AVATAR_MAX_BYTES }),
    async (req, res) => {
      const { user } = sessionOf(res)
      const content = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)
      const contentType = sniffAvatarType(content)
      if (!contentType) throw new HttpError(400, 'invalid_image')
      const now = new Date()
      // Versioned URL: a new photo is a new address, so browsers can cache each one for good.
      const image = `/api/users/${user.id}/avatar?v=${now.getTime()}`
      await db
        .insert(schema.userAvatar)
        .values({ userId: user.id, content, contentType, updatedAt: now })
        .onConflictDoUpdate({
          target: schema.userAvatar.userId,
          set: { content, contentType, updatedAt: now },
        })
      await setImage(req, image)
      res.json({ image })
    },
  )

  router.delete('/me/avatar', async (req, res) => {
    const { user } = sessionOf(res)
    await setImage(req, null)
    await db.delete(schema.userAvatar).where(eq(schema.userAvatar.userId, user.id))
    res.status(204).end()
  })

  /** A photo is shown only to people of the same organization: others get a 404. */
  router.get('/:userId/avatar', async (req, res) => {
    const session = sessionOf(res)
    const { organizationId } = await activeRole(db, session)
    const [row] = await db
      .select({ content: schema.userAvatar.content, contentType: schema.userAvatar.contentType })
      .from(schema.userAvatar)
      .innerJoin(
        schema.member,
        and(
          eq(schema.member.userId, schema.userAvatar.userId),
          eq(schema.member.organizationId, organizationId),
        ),
      )
      .where(eq(schema.userAvatar.userId, req.params.userId))
      .limit(1)
    if (!row) throw new HttpError(404, 'not_found')
    res
      .set({
        'Content-Type': row.contentType,
        // The URL changes with the photo (?v=…): cache it for good, in this browser only.
        'Cache-Control': 'private, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      })
      .send(row.content)
  })

  return router
}
