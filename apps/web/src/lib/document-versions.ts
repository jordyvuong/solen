import type { DocumentBlock, VersionStatus } from '@repo/core'
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from './api'
import { when } from './files'
import { errorMessage } from './messages'
import { PROJECTS_KEY } from './projects'

// Versions of the cahier des charges (docs/adr/0008-documents.md, decision 12).

export interface VersionFile {
  fileId: string | null
  name: string
  /** The version of the file this version of the document saw. */
  version: number
  size: number
  contentType: string
}

export interface DocumentVersion {
  id: string
  /** Set by the approval. */
  number: number | null
  status: VersionStatus
  fromLaunch: boolean
  message: string | null
  requestedBy: string | null
  requesterName: string | null
  createdAt: string
  decidedAt: string | null
  files: VersionFile[]
  validations: {
    approverId: string | null
    approverName: string | null
    decision: 'approve' | 'reject'
    comment: string | null
    createdAt: string
  }[]
}

export interface Versions {
  /** Newest first. */
  versions: (DocumentVersion & { canDecide: boolean; canCancel: boolean })[]
  /** Something differs from the version in force. */
  changed: boolean
  /** Nothing to validate yet. */
  blank: boolean
  canRequest: boolean
  /** No one else would decide: the caller validates in one step. */
  direct: boolean
}

export const versionsKey = (projectId: string) => [...PROJECTS_KEY, projectId, 'spec', 'versions']

export const specVersionsQuery = (projectId: string) =>
  queryOptions({
    queryKey: versionsKey(projectId),
    queryFn: () => api<Versions>(`/projects/${projectId}/spec/versions`),
  })

export const specVersionQuery = (projectId: string, versionId: string) =>
  queryOptions({
    queryKey: [...versionsKey(projectId), versionId],
    queryFn: () =>
      api<DocumentVersion & { content: DocumentBlock[] }>(
        `/projects/${projectId}/spec/versions/${versionId}`,
      ),
  })

export const versionFileUrl = (projectId: string, versionId: string, fileId: string) =>
  `/api/projects/${projectId}/spec/versions/${versionId}/files/${fileId}/content`

/** The version in force: the last approved. */
export const versionInForce = (data: Versions) =>
  data.versions.find((version) => version.status === 'approved')

export const pendingVersion = (data: Versions) =>
  data.versions.find((version) => version.status === 'pending')

/** What the bar says of the working text: "v2 · brouillon", "v1 · validée", "v2 · à valider". */
export function draftLabel(data: Versions) {
  const inForce = versionInForce(data)?.number ?? 0
  if (pendingVersion(data)) return `v${inForce + 1} · à valider`
  if (inForce > 0 && !data.changed) return `v${inForce} · validée`
  return `v${inForce + 1} · brouillon`
}

/** "v1", or what became of a request that never got a number. */
export function versionName(version: DocumentVersion) {
  if (version.number) return `v${version.number}`
  if (version.status === 'pending') return 'Demande en attente'
  return version.status === 'rejected' ? 'Demande refusée' : 'Demande retirée'
}

export function versionLine(version: DocumentVersion) {
  const date = when(version.decidedAt ?? version.createdAt)
  if (version.status === 'pending') {
    return `Demandée par ${version.requesterName ?? 'un ancien membre'} · ${date}`
  }
  if (version.status === 'cancelled') return `Retirée · ${date}`
  const people = version.validations
    .filter((v) => v.decision === (version.status === 'approved' ? 'approve' : 'reject'))
    .map((v) => v.approverName ?? 'un ancien membre')
    .join(', ')
  const verdict = version.status === 'approved' ? 'Validée' : 'Refusée'
  const launch = version.fromLaunch ? ' au lancement' : ''
  return `${verdict}${launch}${people ? ` par ${people}` : ''} · ${date}`
}

/** Ask, withdraw, decide: each refreshes the project (versions, home, bar). */
export function useVersionActions(projectId: string) {
  const queryClient = useQueryClient()
  const base = `/projects/${projectId}/spec/versions`
  const settle = {
    onError: (error: Error) => toast.error(errorMessage(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: PROJECTS_KEY }),
  }
  const request = useMutation({
    mutationFn: (body: { message: string; decision?: 'approve' }) =>
      api<{ number: number | null }>(base, { method: 'POST', body }),
    onSuccess: ({ number }) =>
      toast.success(number ? `Version ${number} validée` : 'Validation demandée'),
    ...settle,
  })
  const cancel = useMutation({
    mutationFn: (versionId: string) => api(`${base}/${versionId}/cancel`, { method: 'POST' }),
    onSuccess: () => toast.success('Demande retirée'),
    ...settle,
  })
  const decide = useMutation({
    mutationFn: ({
      versionId,
      ...body
    }: {
      versionId: string
      decision: 'approve' | 'reject'
      comment: string
    }) =>
      api<{ status: VersionStatus }>(`${base}/${versionId}/decisions`, { method: 'POST', body }),
    onSuccess: ({ status }) =>
      toast.success(
        status === 'approved'
          ? 'Version validée'
          : status === 'rejected'
            ? 'Demande refusée'
            : 'Votre décision est enregistrée',
      ),
    ...settle,
  })
  return { request, cancel, decide }
}
