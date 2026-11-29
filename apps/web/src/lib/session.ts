import type { OrgRole } from '@repo/core'
import { queryOptions } from '@tanstack/react-query'
import { api, ApiError } from './api'

export interface Me {
  user: { id: string; name: string; email: string; image: string | null }
  organization: {
    id: string
    name: string
    slug: string
    memberCount: number
    memberSince: string
  } | null
  role: OrgRole | null
  organizations: { id: string; name: string }[]
  security: {
    twoFactorEnabled: boolean
    /** The active organization requires it of members with a password. */
    twoFactorRequired: boolean
    /** The organization requires two-factor authentication and it is not set up yet. */
    twoFactorSetupRequired: boolean
    hasPassword: boolean
  }
}

export type SignInProviderId = 'google' | 'microsoft' | 'oidc'

export interface Instance {
  needsSetup: boolean
  organizationName: string | null
  /** Configured on the server; the sign-in screen shows one button per provider. */
  providers: { id: SignInProviderId; label: string }[]
}

/** The signed-in user, or null when signed out. Cleared on sign-in and sign-out. */
export const meQuery = queryOptions({
  queryKey: ['me'],
  queryFn: async () => {
    try {
      return await api<Me>('/me')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null
      throw error
    }
  },
  staleTime: Infinity,
})

/** Instance status: setup still needed, the organization's name and the sign-in providers. */
export const setupQuery = queryOptions({
  queryKey: ['setup'],
  queryFn: () => api<Instance>('/setup'),
  staleTime: 0,
})

/** Only same-site paths are followed after sign-in (no open redirect). */
export function safeRedirect(target: string | undefined) {
  return target && target.startsWith('/') && !target.startsWith('//') ? target : '/'
}
