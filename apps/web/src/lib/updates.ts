import { hasUnreadNotes, type AvailableRelease, type ReleaseNotes } from '@repo/core'
import { queryOptions, useQuery } from '@tanstack/react-query'
import { createContext, useContext, useSyncExternalStore } from 'react'
import { api } from './api'
import type { Me } from './session'

/** What GET /api/updates says (ADR 0011): `check` is for administrators only. */
export interface UpdatesView {
  current: { version: string; notes: ReleaseNotes | null }
  check: {
    enabled: boolean
    checkedAt: string | null
    failed: boolean
    /** Newest first. */
    newer: AvailableRelease[]
  } | null
}

export const updatesQuery = queryOptions({
  queryKey: ['updates'],
  queryFn: () => api<UpdatesView>('/updates'),
  staleTime: 60 * 60 * 1000,
})

export const RELEASES_URL = 'https://github.com/jordyvuong/solen/releases'

// The last version whose notes were opened or dismissed, kept in the browser and shared
// by the menu and the window.

const KEY = 'solen.seen-version'
const listeners = new Set<() => void>()
/** Where there is no storage (private window): the choice holds until the page is left. */
let remembered: string | null = null

function read() {
  try {
    return window.localStorage.getItem(KEY) ?? remembered
  } catch {
    return remembered
  }
}

export function markNotesSeen(version: string) {
  remembered = version
  try {
    window.localStorage.setItem(KEY, version)
  } catch {
    // Kept in memory above.
  }
  for (const listener of listeners) listener()
}

function subscribe(onChange: () => void) {
  listeners.add(onChange)
  window.addEventListener('storage', onChange)
  return () => {
    listeners.delete(onChange)
    window.removeEventListener('storage', onChange)
  }
}

/** The running version while its notes are still to be read, else null. */
export function useUnreadVersion(me: Me) {
  const { data } = useQuery(updatesQuery)
  const seen = useSyncExternalStore(subscribe, read, () => null)
  if (!data || !me.organization) return null
  const { notes, version } = data.current
  return hasUnreadNotes({ notes, seen, memberSince: me.organization.memberSince }) ? version : null
}

/** Opens the "Quoi de neuf" window (components/whats-new.tsx). */
export const OpenWhatsNew = createContext<() => void>(() => {})

export function useWhatsNew() {
  return useContext(OpenWhatsNew)
}

const dayFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' })

/** « 28 décembre », from `YYYY-MM-DD`. */
export const releaseDay = (date: string) => dayFormat.format(new Date(`${date}T12:00:00`))
