import { LinkedFiles, type LinkedFilesText } from '#components/linked-files'
import { taskFilesQuery } from '#lib/files'

const TEXT: LinkedFilesText = {
  list: 'Fichiers de la tâche',
  dropLabel: 'Déposer un fichier dans la tâche',
  linkDescription: 'Il reste à sa place dans les fichiers du projet ; la tâche y mène d’un clic.',
  remove: (name) => `Retirer ${name} de la tâche`,
  removeTitle: 'Retirer de la tâche (le fichier reste dans le projet)',
}

/**
 * "Fichiers" of a task (TacheDetail mockup): the files linked to it, a drop zone
 * (kept under Tâches/<RSW-12 Titre>), and a file picked among the project's.
 */
export function TaskFiles({
  projectId,
  taskId,
  canEdit,
}: {
  projectId: string
  taskId: string
  canEdit: boolean
}) {
  return (
    <LinkedFiles
      projectId={projectId}
      query={taskFilesQuery(projectId, taskId)}
      path={`/projects/${projectId}/tasks/${taskId}/files`}
      uploadTarget={{ task: taskId }}
      text={TEXT}
      canEdit={canEdit}
    />
  )
}
