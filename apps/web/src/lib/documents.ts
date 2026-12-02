import type { DocumentBlock } from '@repo/core'
import { queryOptions } from '@tanstack/react-query'
import { api } from './api'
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

/** Where the live copy of the document stands, as the bar shows it. */
export type SaveState = 'connecting' | 'saved' | 'saving' | 'offline'

export const STATE_LABEL: Record<SaveState, string> = {
  connecting: 'Connexion…',
  saved: 'Enregistré',
  saving: 'Enregistrement…',
  offline: 'Hors ligne : vos modifications partiront à la reconnexion',
}

/** A heading of the document, for the outline beside it. */
export interface OutlineItem {
  id: string
  text: string
  level: number
}
