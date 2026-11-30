import type { ProjectIcon } from '@repo/core'
import { queryOptions } from '@tanstack/react-query'
import { api } from './api'
import { PROJECTS_KEY } from './projects'

export type TrashType = 'project' | 'task' | 'file' | 'folder'

export interface TrashItem {
  type: TrashType
  id: string
  projectId: string
  name: string
  key?: string
  size?: number
  holds?: { tasks?: number; files?: number; items?: number }
  deletedAt: string
  deletedById: string | null
  deletedByName: string | null
  purgeAt: string
}

export interface Trash {
  items: TrashItem[]
  projects: { id: string; name: string; code: string; icon: ProjectIcon }[]
}

/** Under the projects' key: `project.changed` (lib/realtime.ts) refreshes it. */
export const trashQuery = queryOptions({
  queryKey: [...PROJECTS_KEY, 'trash'],
  queryFn: () => api<Trash>('/trash'),
})

export const itemKey = (item: { type: TrashType; id: string }) => `${item.type}:${item.id}`

/** Back where it was: each type through its own route (each one logged). */
export function restoreItem(item: TrashItem) {
  const base = `/projects/${item.projectId}`
  const path =
    item.type === 'project'
      ? `${base}/restore`
      : item.type === 'task'
        ? `${base}/tasks/${item.id}/restore`
        : item.type === 'file'
          ? `${base}/files/${item.id}/restore`
          : `${base}/folders/${item.id}/restore`
  return api(path, { method: 'POST' })
}

export const TYPE_LABELS: Record<TrashType, string> = {
  project: 'Projet',
  task: 'Tâche',
  file: 'Fichier',
  folder: 'Dossier',
}

const DAY = 86_400_000
const time = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })
const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'long' })
const date = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })

const startOfDay = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate())

/** The mockup's groups: today, the last seven days, then older. */
export function trashGroup(iso: string, now = new Date()): 'today' | 'week' | 'older' {
  const day = startOfDay(new Date(iso)).getTime()
  const today = startOfDay(now).getTime()
  if (day >= today) return 'today'
  return today - day < 7 * DAY ? 'week' : 'older'
}

export const GROUP_LABELS = { today: 'Aujourd’hui', week: 'Cette semaine', older: 'Plus ancien' }

/** "aujourd’hui à 10:12", "mardi à 17:30", "2 nov. à 14:20". */
export function deletedWhen(iso: string, now = new Date()) {
  const value = new Date(iso)
  const group = trashGroup(iso, now)
  const day =
    group === 'today'
      ? 'aujourd’hui'
      : group === 'week'
        ? weekday.format(value)
        : date.format(value)
  return `${day} à ${time.format(value)}`
}

/** "encore 26 j", "effacé demain", "effacé cette nuit". */
export function timeLeft(purgeAt: string, now = new Date()) {
  const days = Math.round(
    (startOfDay(new Date(purgeAt)).getTime() - startOfDay(now).getTime()) / DAY,
  )
  if (days <= 0) return 'effacé cette nuit'
  if (days === 1) return 'effacé demain'
  return `encore ${days} j`
}
