import { queryOptions } from '@tanstack/react-query'
import { api } from './api'

export interface LinkPreview {
  /** It answers; it exists but is private (sign-in); nothing answers from the server. */
  status: 'ok' | 'restricted' | 'unreachable'
  title: string | null
  host: string
}

/** What the server finds at a link (POST /api/links/preview): kept a few minutes. */
export const linkPreviewQuery = (url: string) =>
  queryOptions({
    queryKey: ['link-preview', url],
    queryFn: () => api<LinkPreview>('/links/preview', { method: 'POST', body: { url } }),
    staleTime: 5 * 60_000,
    retry: false,
  })

/** An http(s) link as typed, or null: the server checks the rest. */
export function linkOrNull(input: string) {
  try {
    const url = new URL(input.trim())
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null
  } catch {
    return null
  }
}
