import { useQuery } from '@tanstack/react-query'
import { LinkedFiles, type LinkedFilesText } from '#components/linked-files'
import { specFilesQuery } from '#lib/files'

const TEXT: LinkedFilesText = {
  list: 'Documents de référence',
  dropLabel: 'Déposer un document de référence',
  linkDescription:
    'Il reste à sa place dans les fichiers du projet ; le cahier des charges s’y réfère.',
  remove: (name) => `Retirer ${name} du cahier des charges`,
  removeTitle: 'Retirer du cahier des charges (le fichier reste dans le projet)',
}

/**
 * The documents that go with the cahier des charges: a call for tenders, the client's own
 * document, annexes. Dropped here (kept in the folder « Cahier des charges ») or picked
 * among the project's files. A reader sees the block only when there is something in it.
 */
export function SpecReferences({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const { data: files } = useQuery(specFilesQuery(projectId))
  if (!canEdit && !files?.length) return null
  return (
    <section aria-labelledby="spec-references" className="mb-8">
      <h2 id="spec-references" className="text-sm font-semibold">
        Documents de référence
      </h2>
      <p className="mt-0.5 mb-2.5 text-[13px] text-muted-foreground">
        Appel d’offres, cahier des charges reçu du client, annexes : ils font foi avec le texte.
      </p>
      <LinkedFiles
        projectId={projectId}
        query={specFilesQuery(projectId)}
        path={`/projects/${projectId}/spec/files`}
        uploadTarget={{ spec: true }}
        text={TEXT}
        canEdit={canEdit}
      />
    </section>
  )
}
