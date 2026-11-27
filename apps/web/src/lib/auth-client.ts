import { createAuthClient } from 'better-auth/client'
import { magicLinkClient, organizationClient, twoFactorClient } from 'better-auth/client/plugins'

// Same origin as the app: requests go to /api/auth (proxied to the API in development).
// Google, Microsoft and the company SSO (generic OIDC) all go through signIn.social.
export const authClient = createAuthClient({
  plugins: [organizationClient(), twoFactorClient(), magicLinkClient()],
})
