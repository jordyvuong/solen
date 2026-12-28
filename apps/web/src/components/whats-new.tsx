import type { ReleaseNotes } from '@repo/core'
import { Alert, AlertDescription, AlertTitle } from '@repo/ui/components/alert'
import { Button } from '@repo/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, CircleAlert, ExternalLink } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { markNotesSeen, OpenWhatsNew, RELEASES_URL, releaseDay, updatesQuery } from '#lib/updates'

/** Features shown before "N autres nouveautés". */
const SHOWN_FEATURES = 5

/** The notes of one version: new things, then fixes folded away. */
export function ReleaseSections({ notes }: { notes: ReleaseNotes }) {
  const [allFeatures, setAllFeatures] = useState(false)
  const [fixesShown, setFixesShown] = useState(false)
  const features = allFeatures ? notes.features : notes.features.slice(0, SHOWN_FEATURES)
  const hidden = notes.features.length - features.length

  return (
    <div className="flex flex-col gap-4 text-sm">
      {notes.features.length > 0 ? (
        <section className="flex flex-col items-start gap-2">
          <h3 className="font-medium">Nouveautés</h3>
          <NoteList items={features} />
          {hidden > 0 ? (
            <Unfold onClick={() => setAllFeatures(true)}>
              {hidden} {hidden > 1 ? 'autres nouveautés' : 'autre nouveauté'}
            </Unfold>
          ) : null}
        </section>
      ) : null}
      {notes.fixes.length > 0 ? (
        <section className="flex flex-col items-start gap-2">
          {fixesShown ? (
            <>
              <h3 className="font-medium">Corrections</h3>
              <NoteList items={notes.fixes} />
            </>
          ) : (
            <Unfold onClick={() => setFixesShown(true)}>
              {notes.fixes.length} {notes.fixes.length > 1 ? 'corrections' : 'correction'}
            </Unfold>
          )}
        </section>
      ) : null}
    </div>
  )
}

export function NoteList({ items }: { items: string[] }) {
  return (
    <ul className="flex list-disc flex-col gap-1 pl-4 leading-normal text-foreground-2">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  )
}

function Unfold({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button variant="ghost" size="sm" className="-ml-2.5 text-muted-foreground" onClick={onClick}>
      {children}
      <ChevronDown aria-hidden />
    </Button>
  )
}

/** "Quoi de neuf": opened from the menu or Ctrl K, never on its own. */
export function WhatsNewProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const { data } = useQuery(updatesQuery)
  const version = data?.current.version
  const notes = data?.current.notes ?? null

  useEffect(() => {
    if (open && version) markNotesSeen(version)
  }, [open, version])

  return (
    <OpenWhatsNew value={() => setOpen(true)}>
      {children}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Quoi de neuf dans Solen {version}</DialogTitle>
            <DialogDescription>
              {notes?.date ? `Version du ${releaseDay(notes.date)}.` : 'Version installée.'}
            </DialogDescription>
          </DialogHeader>
          {/* Only an administrator receives these. */}
          {notes && notes.breaking.length > 0 ? (
            <Alert variant="warning" role="note">
              <CircleAlert />
              <AlertTitle>À savoir</AlertTitle>
              <AlertDescription>
                {notes.breaking.map((item) => (
                  <p key={item}>{item}</p>
                ))}
              </AlertDescription>
            </Alert>
          ) : null}
          {notes ? (
            <ReleaseSections key={version} notes={notes} />
          ) : (
            <p className="text-sm text-muted-foreground">
              Les notes de cette version ne sont pas disponibles ici.
            </p>
          )}
          <a
            href={RELEASES_URL}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 self-start text-[13px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          >
            Toutes les versions
            <ExternalLink aria-hidden className="size-3.5" />
          </a>
        </DialogContent>
      </Dialog>
    </OpenWhatsNew>
  )
}
