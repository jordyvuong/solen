import type { OrgRole } from '@repo/core'
import { queryOptions } from '@tanstack/react-query'
import { api, ApiError } from './api'

export interface Me {
  user: { id: string; name: string; email: string }
  organization: { id: string; name: string; slug: string } | null
  role: OrgRole | null
  organizations: { id: string; name: string }[]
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

/** Instance status: setup still needed, and the organization's name for the sign-in screen. */
export const setupQuery = queryOptions({
  queryKey: ['setup'],
  queryFn: () => api<{ needsSetup: boolean; organizationName: string | null }>('/setup'),
  staleTime: 0,
})

/** Only same-site paths are followed after sign-in (no open redirect). */
export function safeRedirect(target: string | undefined) {
  return target && target.startsWith('/') && !target.startsWith('//') ? target : '/'
}
