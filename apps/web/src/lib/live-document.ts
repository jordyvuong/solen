import { HocuspocusProvider } from '@hocuspocus/provider'
import { useEffect, useState } from 'react'
import * as Y from 'yjs'
import type { SaveState } from './documents'

/** Name of the Yjs fragment the blocks live in: the one the server converts to and from. */
export const FRAGMENT = 'prosemirror'

/** Someone else who has the document open. */
export interface Collaborator {
  id: string
  name: string
  color: string
}

const COLORS = [
  '#F59E0B',
  '#3B82F6',
  '#22C55E',
  '#EC4899',
  '#8B5CF6',
  '#14B8A6',
  '#EF4444',
  '#EAB308',
]

/** The same person always gets the same color, in every window. */
export function collaboratorColor(userId: string) {
  let hash = 0
  for (const character of userId) hash = (hash * 31 + character.charCodeAt(0)) >>> 0
  return COLORS[hash % COLORS.length]!
}

export interface LiveDocument {
  ydoc: Y.Doc
  provider: HocuspocusProvider
}

/** What the page needs to show of the live copy. */
export interface LiveState {
  /** Null until the connection is made (and between two documents). */
  live: LiveDocument | null
  /** The server's copy has arrived: the editor can open on it. */
  synced: boolean
  state: SaveState
  collaborators: Collaborator[]
}

/**
 * Opens a document live (docs/adr/0008-documents.md): a Yjs copy kept in step with the
 * server's through one WebSocket, `/ws/documents/<id>`, authenticated by the session
 * cookie. Leaving the page, or changing document, closes it.
 */
export function useLiveDocument(documentId: string | undefined): LiveState {
  const [live, setLive] = useState<LiveDocument | null>(null)
  const [synced, setSynced] = useState(false)
  const [connected, setConnected] = useState(false)
  const [unsynced, setUnsynced] = useState(0)
  const [collaborators, setCollaborators] = useState<Collaborator[]>([])

  useEffect(() => {
    if (!documentId) return
    const ydoc = new Y.Doc()
    const provider = new HocuspocusProvider({
      url: `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws/documents/${documentId}`,
      name: documentId,
      document: ydoc,
      // The server reads the session cookie; the provider only needs something to send.
      token: 'session',
      onSynced: ({ state }) => setSynced(state),
      onStatus: ({ status }) => setConnected(status === 'connected'),
      onUnsyncedChanges: ({ number }) => setUnsynced(number),
      onAwarenessChange: () => {
        const own = provider.awareness?.clientID
        const others = new Map<string, Collaborator>()
        provider.awareness?.getStates().forEach((awareness, clientId) => {
          const user = awareness.user as Partial<Collaborator> | undefined
          if (clientId === own || !user?.id || !user.name) return
          others.set(user.id, { id: user.id, name: user.name, color: user.color ?? '#9A9AA3' })
        })
        setCollaborators([...others.values()])
      },
    })
    // The provider is a connection to an outside system, opened here and closed below: it
    // cannot be made during render, and the page needs it as soon as it exists.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLive({ ydoc, provider })
    return () => {
      provider.destroy()
      ydoc.destroy()
      setLive(null)
      setSynced(false)
      setConnected(false)
      setUnsynced(0)
      setCollaborators([])
    }
  }, [documentId])

  const state: SaveState = !synced
    ? 'connecting'
    : !connected
      ? 'offline'
      : unsynced > 0
        ? 'saving'
        : 'saved'
  return { live, synced, state, collaborators }
}
