import { createAuthClient } from 'better-auth/client'
import { organizationClient } from 'better-auth/client/plugins'

// Same origin as the app: requests go to /api/auth (proxied to the API in development).
export const authClient = createAuthClient({
  plugins: [organizationClient()],
})
