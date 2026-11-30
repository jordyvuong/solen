import { Router } from 'express'
import { z } from 'zod'
import { HttpError, parseBody } from '../http/errors'
import { checkLinkUrl, previewLink } from '../http/link-preview'

/**
 * Checks a link before it is given as a proof (mockup "Preuve"): does it answer,
 * and its title. Behind requireSession; never reaches a private address.
 */
export function linksRouter({ isAllowed }: { isAllowed?: (address: string) => boolean } = {}) {
  const router = Router()
  router.post('/preview', async (req, res) => {
    const body = parseBody(z.object({ url: z.string().max(2000) }), req.body)
    const url = checkLinkUrl(body.url)
    if (!url) throw new HttpError(400, 'invalid_link')
    res.json(await previewLink(url, { isAllowed }))
  })
  return router
}
