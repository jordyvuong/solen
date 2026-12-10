import { SPEC_SECTIONS } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@repo/ui/components/empty'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, notFound } from '@tanstack/react-router'
import { cn } from '@repo/ui/lib/utils'
import { toast } from 'sonner'
import { useEffect, useState, type ReactNode } from 'react'
import { SoonTag } from '#components/app-shell/soon'
import { DocumentEditor } from '#components/document-editor'
import { CompareButton, CompareChanges, SinceVersion, SpecCompare } from '#components/spec-compare'
import { useCompareShortcut } from '#lib/document-compare'
import { SpecReferences } from '#components/spec-references'
import { RequestValidation, VersionMenu } from '#components/spec-version-bar'
import { SpecVersionView } from '#components/spec-version-view'
import { specVersionsQuery, versionInForce, type Versions } from '#lib/document-versions'
import { initials } from '#lib/projects'
import { useLiveDocument } from '#lib/live-document'
import { SpecIcon } from '#components/icons'
import { ApiError } from '#lib/api'
import { specQuery, startSpec, STATE_LABEL, type OutlineItem, type SpecView } from '#lib/documents'
import { when } from '#lib/files'
import { errorMessage } from '#lib/messages'
import { projectQuery } from '#lib/projects'

export const Route = createFileRoute('/_app/projets/$projectId_/cahier-des-charges')({
  staticData: { title: 'Projets' },
  // `?version=<id>` reads a version (or a request) again, as it was photographed;
  // `?comparer=<id>` reads the text now against it (`derniere`: the version in force).
  validateSearch: (search: Record<string, unknown>): { version?: string; comparer?: string } => {
    const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined)
    const version = text(search.version)
    const comparer = version ? undefined : text(search.comparer)
    return { ...(version && { version }), ...(comparer && { comparer }) }
  },
  loader: async ({ context, params }) => {
    try {
      const [project] = await Promise.all([
        context.queryClient.ensureQueryData(projectQuery(params.projectId)),
        context.queryClient.ensureQueryData(specQuery(params.projectId)),
        context.queryClient.ensureQueryData(specVersionsQuery(params.projectId)),
      ])
      return { crumb: project.name, section: 'Cahier des charges' }
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) throw notFound()
      throw error
    }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: `Cahier des charges · ${loaderData?.crumb ?? 'Projet'} · Ariane` }],
  }),
  notFoundComponent: () => (
    <div className="px-7 py-10 text-sm text-muted-foreground">
      Ce projet n’existe pas ou ne vous est pas visible.{' '}
      <Link to="/" className="text-foreground underline underline-offset-4">
        Retour à l’accueil
      </Link>
    </div>
  ),
  component: SpecPage,
})

/**
 * The project's cahier des charges (cahier des charges, module 2; decisions in
 * docs/adr/0008-documents.md): sections to start from, a block editor, saved as you type.
 */
function SpecPage() {
  const { projectId } = Route.useParams()
  const { version, comparer } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data: versions } = useQuery(specVersionsQuery(projectId))
  // `derniere` (the palette's) stands for the version in force, whichever it is.
  const compareBase =
    comparer === 'derniere' ? (versions ? versionInForce(versions)?.id : undefined) : comparer
  useCompareShortcut({ projectId, data: versions, reading: version, comparing: Boolean(comparer) })
  useEffect(() => {
    if (comparer === 'derniere' && versions && !compareBase) {
      toast.info('Aucune version à comparer : validez d’abord le cahier des charges')
      void navigate({ search: {}, replace: true })
    }
  }, [comparer, compareBase, versions, navigate])
  const queryClient = useQueryClient()
  const { data: spec } = useQuery(specQuery(projectId))
  const { data: project } = useQuery(projectQuery(projectId))
  const [outline, setOutline] = useState<OutlineItem[]>([])
  const { live, synced, state, collaborators } = useLiveDocument(spec?.document?.id)

  const start = useMutation({
    mutationFn: (blank: boolean) => startSpec(projectId, { blank }),
    onSuccess: ({ document }) =>
      queryClient.setQueryData<SpecView>(specQuery(projectId).queryKey, (current) =>
        current ? { ...current, document } : current,
      ),
    onError: (error) => toast.error(errorMessage(error)),
  })

  if (!spec) return null
  const { document, canEdit } = spec

  return (
    <>
      <div className="flex min-h-[52px] flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2 sm:px-7">
        <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <SpecIcon className="size-4" />
          Cahier des charges
        </span>
        {document ? (
          <span
            role={canEdit ? 'status' : undefined}
            aria-live="polite"
            className="text-xs text-muted-foreground"
          >
            {canEdit ? STATE_LABEL[state] : 'Lecture seule'}
          </span>
        ) : null}
        {document && versions ? <VersionMenu projectId={projectId} data={versions} /> : null}
        <span className="flex-1" />
        {collaborators.length > 0 ? (
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="flex">
              {collaborators.map((person, index) => (
                <span
                  key={person.id}
                  title={person.name}
                  className={cn(
                    'flex size-6 items-center justify-center rounded-full text-[11px] font-semibold text-black ring-2 ring-background',
                    index > 0 && '-ml-1.5',
                  )}
                  style={{ backgroundColor: person.color }}
                >
                  {initials(person.name)}
                </span>
              ))}
            </span>
            {collaborators.length === 1 ? 'modifie aussi' : 'modifient aussi'}
          </span>
        ) : null}
        {document ? (
          <>
            {versions ? <CompareButton projectId={projectId} data={versions} /> : null}
            {versions ? (
              <RequestValidation
                projectId={projectId}
                data={versions}
                saving={state === 'saving'}
              />
            ) : null}
          </>
        ) : null}
      </div>
      <div className="flex px-4 pt-9 pb-16 sm:px-7">
        <div className="mx-auto flex w-full max-w-[1000px] items-start gap-12">
          <div className="min-w-0 flex-1">
            <div className="mx-auto w-full max-w-3xl">
              {document && comparer && compareBase && !version && versions ? (
                <SpecCompare projectId={projectId} baseId={compareBase} data={versions} />
              ) : document && version && versions ? (
                <SpecVersionView
                  projectId={projectId}
                  versionId={version}
                  data={versions}
                  onOutline={setOutline}
                />
              ) : document ? (
                <>
                  <header className="mb-8">
                    <h1 className="text-3xl leading-tight font-bold tracking-tight">
                      Cahier des charges{project ? ` — ${project.name}` : ''}
                    </h1>
                    <p className="mt-2.5 text-[13px] text-muted-foreground">
                      Modifié {document.updatedByName ? `par ${document.updatedByName} · ` : ''}
                      {when(document.updatedAt)}
                      {versions ? <SinceVersion projectId={projectId} data={versions} /> : null}
                    </p>
                  </header>
                  {versions ? <LastRefusal projectId={projectId} data={versions} /> : null}
                  <SpecReferences projectId={projectId} canEdit={canEdit} />
                  {live && synced ? (
                    <DocumentEditor
                      key={document.id}
                      live={live}
                      canEdit={canEdit}
                      onOutline={setOutline}
                    />
                  ) : (
                    <div
                      aria-hidden="true"
                      className="flex min-h-[60vh] flex-col gap-3 animate-pulse"
                    >
                      <div className="h-6 w-1/3 rounded bg-muted" />
                      <div className="h-4 w-full rounded bg-muted" />
                      <div className="h-4 w-4/5 rounded bg-muted" />
                    </div>
                  )}
                </>
              ) : (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <SpecIcon />
                    </EmptyMedia>
                    <EmptyTitle>Le cahier des charges n’est pas encore rédigé</EmptyTitle>
                    <EmptyDescription>
                      {canEdit
                        ? 'Il démarre avec les sections types : vous écrivez dans chacune, l’équipe le relit.'
                        : 'Quelqu’un de l’équipe doit le rédiger.'}
                    </EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <ol className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-[13px] text-muted-foreground">
                      {SPEC_SECTIONS.map((section) => (
                        <li key={section}>{section}</li>
                      ))}
                    </ol>
                    {canEdit ? (
                      <div className="flex flex-wrap justify-center gap-2">
                        <Button onClick={() => start.mutate(false)} disabled={start.isPending}>
                          Rédiger le cahier des charges
                        </Button>
                        <Button
                          variant="outline"
                          onClick={() => start.mutate(true)}
                          disabled={start.isPending}
                        >
                          Partir d’un document reçu
                        </Button>
                      </div>
                    ) : null}
                  </EmptyContent>
                </Empty>
              )}
            </div>
          </div>
          {document ? (
            <SidePanel
              outline={outline}
              changes={
                comparer && compareBase && !version ? (
                  <CompareChanges projectId={projectId} baseId={compareBase} />
                ) : null
              }
            />
          ) : null}
        </div>
      </div>
    </>
  )
}

/** The last request was refused and nothing was asked since: say why, above the text. */
function LastRefusal({ projectId, data }: { projectId: string; data: Versions }) {
  const last = data.versions.find((version) => version.status !== 'cancelled')
  if (last?.status !== 'rejected') return null
  const refusal = last.validations.find((v) => v.decision === 'reject')
  return (
    <p className="mb-6 rounded-lg border border-destructive/40 px-3.5 py-2.5 text-sm">
      Dernière demande refusée par {refusal?.approverName ?? 'un ancien membre'} : «{' '}
      {refusal?.comment} »{' '}
      <Link
        to="/projets/$projectId/cahier-des-charges"
        params={{ projectId }}
        search={{ version: last.id }}
        className="underline underline-offset-4"
      >
        Voir ce qui a été refusé
      </Link>
    </p>
  )
}

/** Outline of the document and, later, its comments (Documents mockup). Hidden on narrow windows. */
function SidePanel({ outline, changes }: { outline: OutlineItem[]; changes: ReactNode }) {
  function go(id: string) {
    const block = window.document.querySelector(
      `[data-testid="document-editor"] [data-id="${CSS.escape(id)}"]`,
    )
    block?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <aside
      aria-label="Plan et commentaires"
      className="sticky top-6 hidden w-60 shrink-0 flex-col gap-6 xl:flex"
    >
      {changes ?? (
        <nav aria-label="Plan du document">
          <div className="px-2.5 pb-1.5 text-[11px] font-semibold tracking-wider text-subtle uppercase">
            Plan
          </div>
          {outline.length === 0 ? (
            <p className="px-2.5 text-[13px] text-muted-foreground">Les titres apparaîtront ici.</p>
          ) : (
            <ul className="flex flex-col">
              {outline.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => go(item.id)}
                    className={cn(
                      'w-full truncate rounded-md px-2.5 py-1 text-left text-[13px] text-muted-foreground hover:bg-accent hover:text-foreground',
                      item.level > 2 && 'pl-5',
                    )}
                  >
                    {item.text}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </nav>
      )}
      <section aria-labelledby="spec-comments">
        <div
          id="spec-comments"
          className="flex items-center px-2.5 text-[11px] font-semibold tracking-wider text-subtle uppercase"
        >
          Commentaires
          <SoonTag />
        </div>
      </section>
    </aside>
  )
}
