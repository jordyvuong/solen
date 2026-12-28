import { calendarKey } from './calendar'
import { commentsKey } from './document-comments'
import { onDocumentChanged, type DocumentChanged } from './documents'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { meetingsKey } from './meetings'
import { PROJECTS_KEY } from './projects'
import { STORAGE_KEY } from './storage'

/**
 * Keeps the open tab in sync (apps/api/src/realtime.ts): the server says what
 * changed, never the content, and the tab refetches through the API, which
 * applies the rights. Reconnects with a growing delay (1 s to 30 s).
 */
export function useRealtime() {
  const queryClient = useQueryClient()

  useEffect(() => {
    let socket: WebSocket | null = null
    let retry: ReturnType<typeof setTimeout> | undefined
    let delay = 1000
    let stopped = false

    function connect() {
      const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws'
      socket = new WebSocket(`${protocol}://${window.location.host}/ws`)
      socket.onopen = () => {
        delay = 1000
      }
      socket.onmessage = (event) => {
        const message = parse(event.data)
        if (message?.type === 'project.changed') {
          void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY })
        } else if (message?.type === 'document.changed') {
          onDocumentChanged(queryClient, message as DocumentChanged)
        } else if (message?.type === 'document.comments') {
          void queryClient.invalidateQueries({
            queryKey: commentsKey(String((message as { projectId?: unknown }).projectId)),
          })
        } else if (message?.type === 'meeting.changed') {
          void queryClient.invalidateQueries({
            queryKey: meetingsKey(String((message as { projectId?: unknown }).projectId)),
          })
          void queryClient.invalidateQueries({ queryKey: calendarKey })
        } else if (message?.type === 'storage.changed') {
          void queryClient.invalidateQueries({ queryKey: STORAGE_KEY })
        } else if (message?.type === 'members.changed') {
          // People pickers, the members page, the teams of projects and the member count.
          void queryClient.invalidateQueries({ queryKey: ['organization'] })
          void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY })
          void queryClient.invalidateQueries({ queryKey: ['me'] })
        }
      }
      socket.onclose = () => {
        if (stopped) return
        retry = setTimeout(connect, delay)
        delay = Math.min(delay * 2, 30_000)
      }
    }

    connect()
    return () => {
      stopped = true
      clearTimeout(retry)
      // Giving up on a socket still connecting resets the connection (in development,
      // StrictMode does it at every load): let it open, then close it.
      const current = socket
      if (current?.readyState === WebSocket.CONNECTING) current.onopen = () => current.close()
      else current?.close()
    }
  }, [queryClient])
}

function parse(data: unknown): { type?: unknown } | null {
  try {
    const value: unknown = JSON.parse(String(data))
    return value && typeof value === 'object' ? value : null
  } catch {
    return null
  }
}
