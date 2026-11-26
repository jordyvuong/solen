import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@repo/core'
import type { BetterAuthPlugin } from 'better-auth'
import { createAuthEndpoint } from 'better-auth/api'
import { z } from 'zod'

/**
 * Sign-up is closed: accounts are created only by the first-run setup and by
 * accepting an invitation, through this server-only endpoint (not reachable over
 * HTTP). The `validateUserInfo` gate in auth.ts rejects every other creation.
 */
export const PROVISIONING_METHOD = 'provisioning'

export const provisioning = () =>
  ({
    id: 'provisioning',
    endpoints: {
      provisionUser: createAuthEndpoint.serverOnly(
        {
          method: 'POST',
          body: z.object({
            email: z.email(),
            name: z.string().min(1),
            password: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
          }),
        },
        async (ctx) => {
          const { internalAdapter, password } = ctx.context
          // Setup and invitation links prove the address: it is verified.
          const user = await internalAdapter.createUser(
            { email: ctx.body.email.toLowerCase(), name: ctx.body.name, emailVerified: true },
            { method: PROVISIONING_METHOD },
          )
          await internalAdapter.linkAccount({
            userId: user.id,
            providerId: 'credential',
            accountId: user.id,
            password: await password.hash(ctx.body.password),
          })
          return { userId: user.id }
        },
      ),
    },
  }) satisfies BetterAuthPlugin
