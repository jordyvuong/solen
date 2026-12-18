import type { ProjectIcon } from '@repo/core'
import { queryOptions } from '@tanstack/react-query'
import { api } from './api'
import { PROJECTS_KEY } from './projects'

export type TrashType = 'project' | 'task' | 'file' | 'folder' | 'meeting'

export interface TrashItem {
  type: TrashType
  id: string
  projectId: string
  name: string
  key?: string
  size?: number
  heldAt?: string
  holds?: { tasks?: number; files?: number; items?: number }
  deletedAt: string
  deletedById: string | null
  deletedByName: string | null
  deletedByImage: string | null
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
        : item.type === 'meeting'
          ? `${base}/meetings/${item.id}/restore`
          : item.type === 'file'
            ? `${base}/files/${item.id}/restore`
            : `${base}/folders/${item.id}/restore`
  return api(path, { method: 'POST' })
}

const DAY = 86_400_000
const time = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })
const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'long' })
const date = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })

const startOfDay = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate())

/** "Aujourd’hui, 10:12", "Mardi, 17:30", "2 nov." */
export function deletedWhen(iso: string, now = new Date()) {
  const value = new Date(iso)
  const day = startOfDay(value).getTime()
  const today = startOfDay(now).getTime()
  if (day >= today) return `Aujourd’hui, ${time.format(value)}`
  if (today - day >= 7 * DAY) return date.format(value)
  const name = weekday.format(value)
  return `${name[0]!.toUpperCase()}${name.slice(1)}, ${time.format(value)}`
}

/** Days until the night that erases it: 0 is tonight. */
export function daysLeft(purgeAt: string, now = new Date()) {
  const left = startOfDay(new Date(purgeAt)).getTime() - startOfDay(now).getTime()
  return Math.max(0, Math.round(left / DAY))
}

export const timeLeft = (days: number) =>
  days === 0 ? 'Cette nuit' : days === 1 ? 'Demain' : `Dans ${days} jours`
