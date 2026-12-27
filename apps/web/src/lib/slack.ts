import type { ProjectIcon } from '@repo/core'
import { queryOptions } from '@tanstack/react-query'
import { api } from './api'

/** What GET /api/organization/slack says: never a token. */
export interface SlackSettings {
  connection: {
    teamName: string
    connectedAt: string
    connectedBy: string | null
    /** Slack's code for the last announcement it refused. */
    lastError: string | null
    lastErrorAt: string | null
  } | null
  /** To paste into "From a manifest" when creating the Slack app. */
  manifest: string
  projects: { id: string; name: string; icon: ProjectIcon; channelName: string | null }[]
}

export const SLACK_KEY = ['organization', 'slack'] as const

export const slackQuery = queryOptions({
  queryKey: SLACK_KEY,
  queryFn: () => api<SlackSettings>('/organization/slack'),
})

export interface ProjectSlack {
  connected: boolean
  channel: { id: string; name: string } | null
  canChange: boolean
}

export const projectSlackQuery = (projectId: string) =>
  queryOptions({
    queryKey: [...SLACK_KEY, projectId],
    queryFn: () => api<ProjectSlack>(`/projects/${projectId}/slack`),
  })

export const slackChannelsQuery = (projectId: string) =>
  queryOptions({
    queryKey: [...SLACK_KEY, projectId, 'channels'],
    queryFn: () =>
      api<{ channels: { id: string; name: string; private: boolean }[] }>(
        `/projects/${projectId}/slack/channels`,
      ),
    staleTime: 60_000,
  })
