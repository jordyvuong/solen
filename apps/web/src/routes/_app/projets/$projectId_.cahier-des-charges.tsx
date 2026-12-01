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
import { toast } from 'sonner'
import { DocumentEditor } from '#components/document-editor'
import { SpecIcon } from '#components/icons'
import { PageHeader } from '#components/page'
import { ApiError } from '#lib/api'
import { specQuery, startSpec, type SpecView } from '#lib/documents'
import { when } from '#lib/files'
import { errorMessage } from '#lib/messages'
import { projectQuery } from '#lib/projects'

export const Route = createFileRoute('/_app/projets/$projectId_/cahier-des-charges')({
  staticData: { title: 'Projets' },
  loader: async ({ context, params }) => {
    try {
      const [project] = await Promise.all([
        context.queryClient.ensureQueryData(projectQuery(params.projectId)),
        context.queryClient.ensureQueryData(specQuery(params.projectId)),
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
  const queryClient = useQueryClient()
  const { data: spec } = useQuery(specQuery(projectId))

  const start = useMutation({
    mutationFn: () => startSpec(projectId),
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
      <PageHeader icon={SpecIcon} title="Cahier des charges" width="narrow">
        {document ? (
          <span className="text-xs text-muted-foreground">
            {canEdit ? '' : 'Lecture seule · '}
            Modifié {document.updatedByName ? `par ${document.updatedByName} · ` : ''}
            {when(document.updatedAt)}
          </span>
        ) : null}
      </PageHeader>
      <div className="px-4 pt-6 pb-16 sm:px-7">
        <div className="mx-auto w-full max-w-3xl">
          {document ? (
            <DocumentEditor
              key={document.id}
              projectId={projectId}
              document={document}
              canEdit={canEdit}
            />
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
                  <Button onClick={() => start.mutate()} disabled={start.isPending}>
                    Rédiger le cahier des charges
                  </Button>
                ) : null}
              </EmptyContent>
            </Empty>
          )}
        </div>
      </div>
    </>
  )
}
