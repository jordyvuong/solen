import { blockExcerpt } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import { Switch } from '@repo/ui/components/switch'
import { cn } from '@repo/ui/lib/utils'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ChevronDown } from 'lucide-react'
import { useId, useState } from 'react'
import { DiffArticle } from '#components/diff-article'
import { Shortcut } from '#components/shortcut'
import {
  breakdown,
  fileChangeLabel,
  SPEC_ROUTE as SPEC,
  modifications,
  specCompareQuery,
  type SpecCompare as Compare,
} from '#lib/document-compare'
import {
  versionInForce,
  versionLine,
  versionName,
  type DocumentVersion,
  type Versions,
} from '#lib/document-versions'
import { shortcutAria } from '#lib/shortcuts'

/** "v1 · validée": a version as the comparison names it. */
const chipLabel = (version: DocumentVersion) =>
  version.status === 'approved' ? `${versionName(version)} · validée` : versionName(version)

/** The versions the text can be read against: not a request that was withdrawn. */
const comparable = (data: Versions) => data.versions.filter((v) => v.status !== 'cancelled')

/**
 * "Comparer avec une version", in the bar of the page. C compares with the version in force
 * (or with the one being read) and, in a comparison, goes back to the text.
 */
export function CompareButton({ projectId, data }: { projectId: string; data: Versions }) {
  const versions = comparable(data)
  const inForce = versionInForce(data)
  if (versions.length === 0) {
    return (
      <span title="Aucune version à comparer : validez d’abord le cahier des charges">
        <Button variant="outline" size="sm" disabled>
          Comparer avec une version
        </Button>
      </span>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="outline" size="sm" aria-keyshortcuts={shortcutAria(['C'])} />}
      >
        Comparer avec une version
        <ChevronDown aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuGroup>
          {versions.map((version) => (
            <DropdownMenuItem
              key={version.id}
              render={<Link to={SPEC} params={{ projectId }} search={{ comparer: version.id }} />}
              className="flex-col items-start gap-0.5"
            >
              <span className="flex w-full items-center">
                {chipLabel(version)}
                {version.id === inForce?.id ? <Shortcut keys={['C']} className="ml-auto" /> : null}
              </span>
              <span className="text-xs text-muted-foreground">{versionLine(version)}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** "6 modifications depuis la v1", in the line under the title: a way into the comparison. */
export function SinceVersion({ projectId, data }: { projectId: string; data: Versions }) {
  const inForce = versionInForce(data)
  const { data: compare } = useQuery({
    ...specCompareQuery(projectId, null, true),
    enabled: Boolean(inForce),
  })
  if (!inForce || !compare || compare.summary.total === 0) return null
  return (
    <>
      {' · '}
      <Link
        to={SPEC}
        params={{ projectId }}
        search={{ comparer: inForce.id }}
        className="underline underline-offset-4 hover:text-foreground"
      >
        {modifications(compare.summary)} depuis la v{inForce.number}
      </Link>
    </>
  )
}

const MARK = {
  added: { symbol: '+', label: 'Ajout', tone: 'bg-success/15 text-success-soft' },
  changed: { symbol: '~', label: 'Changement', tone: 'bg-warning/15 text-warning-soft' },
  removed: { symbol: '−', label: 'Retrait', tone: 'bg-destructive/15 text-destructive-soft' },
} as const

/** The text now against a version: the strip above, the text marked, the documents that changed. */
export function SpecCompare({
  projectId,
  baseId,
  data,
}: {
  projectId: string
  baseId: string
  data: Versions
}) {
  const { data: compare, isError } = useQuery(specCompareQuery(projectId, baseId))
  const [all, setAll] = useState(false)
  const switchLabel = useId()
  const base = data.versions.find((version) => version.id === baseId)

  return (
    <div className="flex flex-col gap-6">
      <section
        aria-label="Comparaison"
        className="flex flex-col gap-2.5 rounded-xl border bg-card p-3.5"
      >
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold">Comparaison</h2>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
              {base ? chipLabel(base) : 'Version'}
              <ChevronDown aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-80">
              <DropdownMenuGroup>
                {comparable(data).map((version) => (
                  <DropdownMenuItem
                    key={version.id}
                    render={
                      <Link to={SPEC} params={{ projectId }} search={{ comparer: version.id }} />
                    }
                    className="flex-col items-start gap-0.5"
                  >
                    <span>{chipLabel(version)}</span>
                    <span className="text-xs text-muted-foreground">{versionLine(version)}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="text-[13px] text-muted-foreground">avec le texte en cours</span>
          <span className="flex-1" />
          <span className="flex items-center gap-2 text-[13px]">
            <Switch aria-labelledby={switchLabel} checked={all} onCheckedChange={setAll} />
            <span id={switchLabel}>Tout le texte</span>
          </span>
          <Button
            variant="outline"
            size="sm"
            nativeButton={false}
            render={<Link to={SPEC} params={{ projectId }} search={{}} />}
            aria-keyshortcuts={shortcutAria(['C'])}
          >
            Revenir à l’édition
            <Shortcut keys={['C']} />
          </Button>
        </div>
        {compare ? (
          <p role="status" className="text-[13px] text-muted-foreground">
            {compare.summary.total === 0 ? (
              'Aucune différence : le texte en cours est celui de cette version.'
            ) : (
              <>
                <span className="font-medium text-foreground">
                  {modifications(compare.summary)}
                </span>{' '}
                · {breakdown(compare.summary)}
              </>
            )}
          </p>
        ) : null}
      </section>
      {compare ? <Result compare={compare} all={all} /> : null}
      {isError ? (
        <p className="text-sm text-muted-foreground">Cette comparaison n’est pas disponible.</p>
      ) : null}
    </div>
  )
}

function Result({ compare, all }: { compare: Compare; all: boolean }) {
  if (compare.summary.total === 0) return null
  return (
    <>
      {compare.files.length > 0 ? (
        <section aria-label="Documents de référence qui ont changé">
          <h3 className="mb-2 text-sm font-semibold">Documents de référence</h3>
          <ul className="flex flex-col gap-1.5">
            {compare.files.map((file) => (
              <li
                key={file.kind + file.name}
                className={cn(
                  'rounded-lg border px-3 py-2 text-sm',
                  file.kind === 'added' && 'border-success/40',
                  file.kind === 'removed' && 'border-destructive/40',
                  file.kind === 'replaced' && 'border-warning/40',
                )}
              >
                {fileChangeLabel(file)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {compare.blocks ? <DiffArticle blocks={compare.blocks} all={all} /> : null}
    </>
  )
}

/** The changes, one by one, in the column beside the text: each leads to its place. */
export function CompareChanges({ projectId, baseId }: { projectId: string; baseId: string }) {
  const { data: compare } = useQuery(specCompareQuery(projectId, baseId))
  const changes = (compare?.blocks ?? []).flatMap((entry, index) =>
    entry.change === 'same' ? [] : [{ entry, index }],
  )

  function go(index: number) {
    window.document
      .querySelector(`[data-diff-index="${index}"]`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  return (
    <nav aria-label="Modifications">
      <div className="px-2.5 pb-1.5 text-[11px] font-semibold tracking-wider text-subtle uppercase">
        Modifications
      </div>
      {changes.length === 0 ? (
        <p className="px-2.5 text-[13px] text-muted-foreground">
          {compare ? 'Aucune modification du texte.' : 'Lecture…'}
        </p>
      ) : (
        <ul className="flex flex-col">
          {changes.map(({ entry, index }) => {
            const mark = MARK[entry.change as keyof typeof MARK]
            return (
              <li key={index}>
                <button
                  type="button"
                  onClick={() => go(index)}
                  className="flex w-full gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13px] hover:bg-accent"
                >
                  <span
                    aria-hidden
                    className={cn(
                      'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md text-xs font-bold',
                      mark.tone,
                    )}
                  >
                    {mark.symbol}
                  </span>
                  <span className="min-w-0">
                    <span className="sr-only">{mark.label} : </span>
                    <span className="line-clamp-2 text-foreground">
                      {blockExcerpt(entry.block) || '(bloc sans texte)'}
                    </span>
                    {entry.section ? (
                      <span className="block truncate text-xs text-muted-foreground">
                        {entry.section}
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </nav>
  )
}
