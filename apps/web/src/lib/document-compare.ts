import type { DiffBlock, DiffSummary, FileChange, VersionStatus } from '@repo/core'
import { queryOptions } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useEffect } from 'react'
import { toast } from 'sonner'
import { api } from './api'
import { versionInForce, type Versions } from './document-versions'
import { PROJECTS_KEY } from './projects'

// The text now, read against a version (docs/adr/0008-documents.md, decision 13).

export const SPEC_ROUTE = '/projets/$projectId/cahier-des-charges' as const

export interface SpecCompare {
  base: { id: string; number: number | null; status: VersionStatus }
  summary: DiffSummary
  files: FileChange[]
  /** Absent from the count alone (`summary`). */
  blocks?: DiffBlock[]
}

export const compareKey = (projectId: string) => [...PROJECTS_KEY, projectId, 'spec', 'compare']

/** `base` is a version's id; without one, the version in force. */
export const specCompareQuery = (projectId: string, base: string | null, summary = false) =>
  queryOptions({
    queryKey: [...compareKey(projectId), base ?? 'in-force', summary ? 'summary' : 'full'],
    queryFn: () =>
      api<SpecCompare>(
        `/projects/${projectId}/spec/compare?${new URLSearchParams({
          ...(base ? { base } : {}),
          ...(summary ? { summary: 'true' } : {}),
        })}`,
      ),
  })

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`

/** "6 modifications", "1 modification". */
export const modifications = (summary: DiffSummary) => count(summary.total, 'modification')

/** "3 ajouts · 2 changements · 1 retrait · 1 document", what is zero left out. */
export function breakdown(summary: DiffSummary) {
  return [
    summary.added > 0 && count(summary.added, 'ajout'),
    summary.changed > 0 && count(summary.changed, 'changement'),
    summary.removed > 0 && count(summary.removed, 'retrait'),
    summary.files > 0 && count(summary.files, 'document de référence', 'documents de référence'),
  ]
    .filter(Boolean)
    .join(' · ')
}

/** What a change of a document of reference says. */
export function fileChangeLabel(change: FileChange) {
  if (change.kind === 'added') return `Document ajouté : ${change.name}`
  if (change.kind === 'removed') return `Document retiré : ${change.name}`
  return `Document remplacé : ${change.name} (v${change.from} → v${change.to})`
}

/** C: compare the text with the version in force, or with the one being read; again, go back. */
export function useCompareShortcut({
  projectId,
  data,
  reading,
  comparing,
}: {
  projectId: string
  data: Versions | undefined
  /** The version being read (`?version=`). */
  reading: string | undefined
  comparing: boolean
}) {
  const navigate = useNavigate()
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
      if (event.key.toLowerCase() !== 'c' || !data) return
      const target = event.target as HTMLElement | null
      if (
        target?.closest(
          'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"][data-open]',
        )
      ) {
        return
      }
      event.preventDefault()
      const base = reading ?? versionInForce(data)?.id
      if (comparing) void navigate({ to: SPEC_ROUTE, params: { projectId }, search: {} })
      else if (base)
        void navigate({ to: SPEC_ROUTE, params: { projectId }, search: { comparer: base } })
      else toast.info('Aucune version à comparer : validez d’abord le cahier des charges')
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [navigate, projectId, data, reading, comparing])
}
