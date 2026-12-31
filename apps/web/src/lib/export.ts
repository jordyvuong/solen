import { toast } from 'sonner'
import { download } from './files'

/** Downloads the whole project as one archive (ADR 0013); hours are written in this time zone. */
export function exportProject(projectId: string) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  toast('Préparation de l’export', { description: 'Le téléchargement démarre dans un instant.' })
  download(`/api/projects/${projectId}/export?timeZone=${encodeURIComponent(timeZone)}`)
}
