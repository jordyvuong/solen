import type { DocumentBlock } from '@repo/core'
import { queryOptions, type QueryClient } from '@tanstack/react-query'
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

/** `blank`: a document received stands for the cahier des charges, no sections to fill. */
export const startSpec = (projectId: string, { blank = false } = {}) =>
  api<{ document: ProjectDocument }>(`/projects/${projectId}/spec`, {
    method: 'POST',
    body: { blank },
  })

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

export interface DocumentChanged {
  projectId?: string
  documentId?: string
  revision?: number
  updatedAt?: string
  updatedByName?: string
}

/**
 * A save of the live editor says what the page shows (who, when): the cache is patched,
 * without fetching the whole document again every few seconds while someone types. A
 * document that has just been started is fetched.
 */
export function onDocumentChanged(queryClient: QueryClient, change: DocumentChanged) {
  const { queryKey } = specQuery(String(change.projectId))
  // What a page shows of the text read against a version (the count, the comparison).
  void queryClient.invalidateQueries({ queryKey: [...queryKey, 'compare'] })
  const current = queryClient.getQueryData<SpecView>(queryKey)
  const { revision, updatedAt, updatedByName, documentId } = change
  if (!updatedAt || !revision || current?.document?.id !== documentId) {
    void queryClient.invalidateQueries({ queryKey })
    return
  }
  const document = current!.document!
  // The text was the version in force: from now on it differs, the bar says so.
  const versions = queryClient.getQueryData<{ changed: boolean }>([...queryKey, 'versions'])
  if (versions && !versions.changed) {
    void queryClient.invalidateQueries({ queryKey: [...queryKey, 'versions'], exact: true })
  }
  queryClient.setQueryData<SpecView>(queryKey, {
    ...current!,
    document: {
      ...document,
      revision,
      updatedAt,
      updatedByName: updatedByName ?? document.updatedByName,
    },
  })
}
