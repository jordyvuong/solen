import { isBlockedFileName } from '@repo/core'
import type { FolderKind } from '@repo/core'
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, ApiError } from './api'
import { errorMessage } from './messages'
import { PROJECTS_KEY } from './projects'

export interface ProjectFile {
  id: string
  folderId: string | null
  name: string
  version: number
  size: number
  contentType: string
  createdAt: string
  updatedAt: string
  updatedByName: string | null
  deletedAt: string | null
  deletedByName: string | null
  purgeAt: string | null
}

export interface ProjectFolder {
  id: string
  parentId: string | null
  name: string
  kind: FolderKind | null
  createdAt: string
  deletedAt: string | null
  deletedByName: string | null
  purgeAt: string | null
}

export interface FilesTree {
  folders: ProjectFolder[]
  files: ProjectFile[]
  /** Absent from the trash listing. */
  limits?: { maxFileBytes: number }
}

/** Under the project's key: `project.changed` (lib/realtime.ts) refreshes it. */
export const filesQuery = (projectId: string, trash = false) =>
  queryOptions({
    queryKey: [...PROJECTS_KEY, projectId, 'files', trash ? 'trash' : 'tree'],
    queryFn: () => api<FilesTree>(`/projects/${projectId}/files${trash ? '?corbeille=true' : ''}`),
  })

export const fileUrl = (projectId: string, fileId: string, { download = false } = {}) =>
  `/api/projects/${projectId}/files/${fileId}/content${download ? '?download=true' : ''}`

/** "4,2 Mo", "820 Ko", "12 octets". */
export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} octet${bytes > 1 ? 's' : ''}`
  const units = ['Ko', 'Mo', 'Go', 'To']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  const digits = value < 10 ? 1 : 0
  return `${value.toLocaleString('fr-FR', { maximumFractionDigits: digits })} ${units[unit]}`
}

export type FileFamily =
  'image' | 'pdf' | 'video' | 'audio' | 'sheet' | 'slides' | 'text' | 'archive' | 'other'

/** What a file is, for its icon: by its type, else by its extension. */
export function fileFamily(file: { name: string; contentType: string }): FileFamily {
  const type = file.contentType
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  if (type.startsWith('image/')) return 'image'
  if (type === 'application/pdf' || extension === 'pdf') return 'pdf'
  if (type.startsWith('video/')) return 'video'
  if (type.startsWith('audio/')) return 'audio'
  if (['xls', 'xlsx', 'ods', 'csv', 'numbers'].includes(extension)) return 'sheet'
  if (['ppt', 'pptx', 'odp', 'key'].includes(extension)) return 'slides'
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(extension)) return 'archive'
  if (
    type.startsWith('text/') ||
    ['doc', 'docx', 'odt', 'md', 'rtf', 'pages'].includes(extension)
  ) {
    return 'text'
  }
  return 'other'
}

/** The folders from the root down to `folderId`, for the path above the list. */
export function folderPath(folders: ProjectFolder[], folderId: string | null): ProjectFolder[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  const path: ProjectFolder[] = []
  let current = folderId ? byId.get(folderId) : undefined
  while (current) {
    path.unshift(current)
    current = current.parentId ? byId.get(current.parentId) : undefined
  }
  return path
}

export interface Upload {
  /** Temporary id of the row shown while it uploads. */
  key: string
  name: string
  folderId: string | null
  size: number
  /** 0 to 1. */
  progress: number
}

/**
 * Sends one file (XMLHttpRequest: fetch cannot report upload progress). The
 * bytes go raw, as application/octet-stream; name, folder and type in the query.
 */
export function uploadFile(
  projectId: string,
  file: File,
  /**
   * A folder to put it in, `{ version: fileId }` for a new version of that file,
   * `{ task: taskId }` to drop it in a task (kept under Tâches, linked to it), or
   * `{ spec: true }` to add it to the cahier des charges (kept in its folder).
   */
  target:
    | string
    | null
    | { version: string }
    | { task: string }
    | { spec: true }
    | { evidence: { phaseId: string; criterionId: string } },
  onProgress: (progress: number) => void,
): Promise<ProjectFile & { replaced: boolean }> {
  const query = new URLSearchParams({
    name: file.name,
    type: file.type || 'application/octet-stream',
  })
  if (typeof target === 'string') query.set('folderId', target)
  const path =
    target && typeof target === 'object'
      ? 'task' in target
        ? `/api/projects/${projectId}/tasks/${target.task}/files/upload`
        : 'spec' in target
          ? `/api/projects/${projectId}/spec/files/upload`
          : 'evidence' in target
            ? `/api/projects/${projectId}/phases/${target.evidence.phaseId}/criteria/${target.evidence.criterionId}/evidence`
            : `/api/projects/${projectId}/files/${target.version}/versions`
      : `/api/projects/${projectId}/files`
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('POST', `${path}?${query}`)
    request.setRequestHeader('Content-Type', 'application/octet-stream')
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total)
    }
    request.onload = () => {
      let payload: unknown = null
      try {
        payload = JSON.parse(request.responseText)
      } catch {
        // Not JSON: the status speaks.
      }
      if (request.status >= 200 && request.status < 300) {
        resolve(payload as ProjectFile & { replaced: boolean })
        return
      }
      const code =
        payload &&
        typeof payload === 'object' &&
        'error' in payload &&
        typeof payload.error === 'string'
          ? payload.error
          : 'unknown_error'
      reject(new ApiError(request.status, code))
    }
    request.onerror = () => reject(new TypeError('network'))
    request.send(file)
  })
}

/**
 * A change to the files, shown at once (optimistic) and rolled back with the
 * API's reason if it refuses. Both the tree and the trash refetch after.
 */
export function useFilesChange<V>(
  projectId: string,
  mutationFn: (variables: V) => Promise<unknown>,
  apply: (tree: FilesTree, variables: V) => FilesTree,
) {
  const queryClient = useQueryClient()
  const key = filesQuery(projectId).queryKey
  return useMutation({
    mutationFn,
    onMutate: async (variables) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData(key)
      if (previous) queryClient.setQueryData(key, apply(previous, variables))
      return { previous }
    },
    onError: (error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous)
      toast.error(errorMessage(error))
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY, projectId, 'files'] }),
  })
}

const dayFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })
const timeFormat = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })

/** "14:32" today, "6 janv." before. */
export function when(iso: string) {
  const date = new Date(iso)
  const today = new Date().toDateString() === date.toDateString()
  return today ? timeFormat.format(date) : dayFormat.format(date)
}

export interface FileVersion {
  number: number
  size: number
  contentType: string
  uploadedByName: string | null
  createdAt: string
  current: boolean
}

/** A file's versions, newest first (not for guests: the API answers 403). */
export const versionsQuery = (projectId: string, fileId: string) =>
  queryOptions({
    queryKey: [...PROJECTS_KEY, projectId, 'files', 'versions', fileId],
    queryFn: async () =>
      (await api<{ versions: FileVersion[] }>(`/projects/${projectId}/files/${fileId}/versions`))
        .versions,
  })

export const versionUrl = (
  projectId: string,
  fileId: string,
  number: number,
  { download = false } = {},
) =>
  `/api/projects/${projectId}/files/${fileId}/versions/${number}/content${download ? '?download=true' : ''}`

/** Starts a download in the page (the server says "attachment"). */
export function download(url: string) {
  const link = document.createElement('a')
  link.href = url
  link.click()
}

/** A file that did not go in, and why (shown in the refusal dialog). */
export interface Refusal {
  name: string
  size: number
  code: string
}

/**
 * Why a file would be refused, known before sending it: a program or script,
 * or too large. The server checks again (and runs the antivirus).
 */
export function refusalBeforeUpload(file: File, maxFileBytes: number | undefined) {
  if (isBlockedFileName(file.name)) return 'blocked_file_type'
  if (maxFileBytes !== undefined && file.size > maxFileBytes) return 'file_too_large'
  return null
}

/** The reason in plain words, and what to do about it. */
export function refusalText(refusal: Refusal, maxFileBytes: number | undefined) {
  switch (refusal.code) {
    case 'blocked_file_type':
      return {
        reason: 'Programme ou script',
        help: 'Les programmes et scripts (.exe, .app, .dmg, .bat, .ps1…) ne peuvent pas être déposés : ils pourraient s’exécuter sur l’ordinateur de qui les ouvre.',
      }
    case 'file_infected':
      return {
        reason: 'Menace détectée par l’antivirus',
        help: 'Le fichier n’a pas été enregistré et la tentative est inscrite au journal d’audit. Analysez-le avec l’antivirus de votre ordinateur.',
      }
    case 'file_too_large':
      return {
        reason: `Trop volumineux (${formatSize(refusal.size)})`,
        help: maxFileBytes
          ? `La limite est de ${formatSize(maxFileBytes)} par fichier. Les fichiers lourds (vidéos, rendus) restent sur le NAS ou le serveur de l’équipe : ajoutez plutôt un lien.`
          : 'Il dépasse la taille acceptée par le serveur.',
      }
    case 'antivirus_unavailable':
      return {
        reason: 'Antivirus indisponible',
        help: 'Par précaution, aucun fichier n’entre sans être analysé. Réessayez dans un instant ; si cela dure, prévenez l’administrateur.',
      }
    case 'invalid_name':
      return {
        reason: 'Nom invalide',
        help: 'Renommez le fichier sur votre ordinateur, puis déposez-le de nouveau.',
      }
    case 'path_too_long':
      return {
        reason: 'Chemin trop long',
        help: 'Raccourcissez le nom du fichier ou de ses dossiers.',
      }
    case 'name_taken':
      return { reason: 'Nom déjà pris', help: 'Un dossier porte déjà ce nom à cet endroit.' }
    default:
      return { reason: 'Dépôt impossible', help: errorMessage(new ApiError(0, refusal.code)) }
  }
}

/** The files linked to a task (under the project's files key: any file change refreshes it). */
export const taskFilesQuery = (projectId: string, taskId: string) =>
  queryOptions({
    queryKey: [...PROJECTS_KEY, projectId, 'files', 'task', taskId],
    queryFn: async () =>
      (await api<{ files: ProjectFile[] }>(`/projects/${projectId}/tasks/${taskId}/files`)).files,
  })

/** Where a file opens: its folder in the Fichiers page, with its preview. */
export const fileLink = (projectId: string, file: { id: string; folderId: string | null }) => ({
  to: '/projets/$projectId/fichiers' as const,
  params: { projectId },
  search: { ...(file.folderId ? { dossier: file.folderId } : {}), fichier: file.id },
})

/** "à l’instant", "il y a 12 min", "il y a 3 h", "il y a 2 j", "1 sem.", then the date. */
export function ago(iso: string, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000))
  if (minutes < 1) return 'à l’instant'
  if (minutes < 60) return `il y a ${minutes} min`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `il y a ${hours} h`
  const days = Math.round(hours / 24)
  if (days < 7) return `il y a ${days} j`
  if (days < 30) return `${Math.round(days / 7)} sem.`
  return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(new Date(iso))
}

/**
 * Where a file is, in a few words (mockup "Preuve"): the task's number for a file
 * kept under Tâches, else its folder's name, else the project's root.
 */
export function fileWhere(folders: ProjectFolder[], folderId: string | null) {
  const path = folderPath(folders, folderId)
  if (path.length === 0) return 'Racine du projet'
  if (path[0]!.kind === 'tasks' && path[1]) return path[1].name.split(' ')[0]!
  return path.at(-1)!.name
}

/** The documents that go with the cahier des charges (a call for tenders, the client's own). */
export const specFilesQuery = (projectId: string) =>
  queryOptions({
    queryKey: [...PROJECTS_KEY, projectId, 'files', 'spec'],
    queryFn: async () =>
      (await api<{ files: ProjectFile[] }>(`/projects/${projectId}/spec/files`)).files,
  })
