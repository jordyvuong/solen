import { HocuspocusProvider } from '@hocuspocus/provider'
import { DOCUMENT_RESET_CODE } from '@repo/core'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import * as Y from 'yjs'
import type { SaveState } from './documents'

/** Name of the Yjs fragment the blocks live in: the one the server converts to and from. */
export const FRAGMENT = 'prosemirror'

/**
 * How long « Enregistrement… » stays after our last keystroke: the server has it at once
 * but writes it a second later, and a label that flips between two words says nothing.
 */
const SAVING_LINGER_MS = 2000

/** Someone else who has the document open. */
export interface Collaborator {
  id: string
  name: string
  color: string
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
  /** Keystrokes the server does not have yet. */
  sending: boolean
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
  const [wroteJustNow, setWroteJustNow] = useState(false)
  const [collaborators, setCollaborators] = useState<Collaborator[]>([])
  /** Raised when the server drops its copy: ours is thrown away and a new one opened. */
  const [generation, setGeneration] = useState(0)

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
      onClose: ({ event }) => {
        if (event.code !== DOCUMENT_RESET_CODE) return
        if (event.reason === 'rejected') {
          toast.error(
            'Les dernières modifications n’ont pas pu être enregistrées (document trop volumineux ou illisible). Voici la dernière version enregistrée.',
            { id: 'document-rejected', duration: 15_000 },
          )
        }
        // This copy must never be sent again: stop it now, before it reconnects.
        provider.destroy()
        setGeneration((current) => current + 1)
      },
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
    let settled: number | undefined
    ydoc.on('update', (_update: Uint8Array, origin: unknown) => {
      // What colleagues wrote comes through the provider: only our own writing counts.
      if (origin === provider) return
      setWroteJustNow(true)
      window.clearTimeout(settled)
      settled = window.setTimeout(() => setWroteJustNow(false), SAVING_LINGER_MS)
    })
    // The provider is a connection to an outside system, opened here and closed below: it
    // cannot be made during render, and the page needs it as soon as it exists.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLive({ ydoc, provider })
    return () => {
      window.clearTimeout(settled)
      provider.destroy()
      ydoc.destroy()
      setLive(null)
      setSynced(false)
      setConnected(false)
      setUnsynced(0)
      setWroteJustNow(false)
      setCollaborators([])
    }
  }, [documentId, generation])

  const state: SaveState = !synced
    ? 'connecting'
    : !connected
      ? 'offline'
      : unsynced > 0 || wroteJustNow
        ? 'saving'
        : 'saved'
  const sending = synced && connected && unsynced > 0
  return { live, synced, state, sending, collaborators }
}
