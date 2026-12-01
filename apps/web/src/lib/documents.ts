import type { DocumentBlock } from '@repo/core'
import { queryOptions } from '@tanstack/react-query'
import { api, ApiError } from './api'
import { PROJECTS_KEY } from './projects'

/** A project document as the API gives it (docs/adr/0008-documents.md). */
export interface ProjectDocument {
  id: string
  kind: 'spec' | 'minutes' | 'note'
  title: string
  content: DocumentBlock[]
  /** Raised at each save: a save made on an older one is refused. */
  revision: number
  updatedAt: string
  updatedByName: string | null
}

export interface SpecView {
  /** Null until someone starts the cahier des charges. */
  document: ProjectDocument | null
  /** The sections a new one starts with. */
  template: DocumentBlock[]
  canEdit: boolean
}

/** Under the project's key: `document.changed` (lib/realtime.ts) refreshes it. */
export const specQuery = (projectId: string) =>
  queryOptions({
    queryKey: [...PROJECTS_KEY, projectId, 'spec'],
    queryFn: () => api<SpecView>(`/projects/${projectId}/spec`),
  })

export const startSpec = (projectId: string) =>
  api<{ document: ProjectDocument }>(`/projects/${projectId}/spec`, { method: 'POST' })

/** A save refused because someone saved first: what is there now. */
export class DocumentChangedError extends Error {
  constructor(readonly current: ProjectDocument) {
    super('document_changed')
    this.name = 'DocumentChangedError'
  }
}

/** Saves the blocks on top of `revision`; throws `DocumentChangedError` when it is not the current one. */
export async function saveDocument(
  projectId: string,
  documentId: string,
  body: { revision: number; content?: DocumentBlock[]; title?: string },
  { keepalive = false } = {},
) {
  const response = await fetch(`/api/projects/${projectId}/documents/${documentId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'same-origin',
    // The page is closing: the browser lets this one finish (up to 64 KB).
    keepalive,
  })
  const payload: unknown = await response.json().catch(() => null)
  if (response.status === 409 && payload && typeof payload === 'object' && 'document' in payload) {
    throw new DocumentChangedError((payload as { document: ProjectDocument }).document)
  }
  if (!response.ok) {
    const code =
      payload &&
      typeof payload === 'object' &&
      'error' in payload &&
      typeof payload.error === 'string'
        ? payload.error
        : 'unknown_error'
    throw new ApiError(response.status, code)
  }
  return (payload as { document: ProjectDocument }).document
}

export type SaveState = 'saved' | 'dirty' | 'saving' | 'offline' | 'conflict'

/** A heading of the document, for the outline beside it. */
export interface OutlineItem {
  id: string
  text: string
  level: number
}

export const STATE_LABEL: Record<SaveState, string> = {
  saved: 'Enregistré',
  dirty: 'Modifications en attente…',
  saving: 'Enregistrement…',
  offline: 'Hors ligne : nouvel essai en cours…',
  conflict: 'Non enregistré',
}
