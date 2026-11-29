import { cn } from '@repo/ui/lib/utils'
import { buttonVariants } from '@repo/ui/components/button'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { TaskRow } from '#components/task-row'
import { currentPhase } from '#lib/gates'
import type { Project } from '#lib/projects'
import { tasksQuery, useCompleteTask } from '#lib/tasks'

/** Open tasks shown before "Voir les N tâches". */
const SHOWN = 5

/**
 * "Tâches de l'étape" (Projet mockup): the open tasks of the phase in progress,
 * the soonest due first, each finished in one click; the board for the rest.
 * Without a phase in progress, every task of the project.
 */
export function PhaseTasks({ project, canComplete }: { project: Project; canComplete: boolean }) {
  const { data: tasks } = useQuery(tasksQuery(project.id))
  const complete = useCompleteTask()
  const phase = currentPhase(project)
  const scope = (tasks ?? []).filter((task) => !phase || task.phaseId === phase.id)
  const open = scope
    .filter((task) => task.status !== 'done')
    .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.rank - b.rank)
  const done = scope.length - open.length
  const title = phase ? 'Tâches de l’étape' : 'Tâches'
  const board = { to: '/projets/$projectId/taches', params: { projectId: project.id } } as const

  return (
    <section aria-labelledby="phase-tasks" className="overflow-hidden rounded-xl border bg-card">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-[18px] pt-4 pb-3">
        <h2 id="phase-tasks" className="text-base font-semibold">
          {title}
        </h2>
        <span className="num text-[13px] text-muted-foreground">
          {open.length} ouverte{open.length > 1 ? 's' : ''} · {done} terminée{done > 1 ? 's' : ''}
        </span>
        <Link
          {...board}
          className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'ml-auto')}
        >
          Ouvrir le tableau
        </Link>
      </div>
      {open.length === 0 ? (
        <div className="flex flex-col items-start gap-3 border-t px-[18px] py-4">
          <p className="text-sm text-muted-foreground">
            {scope.length > 0
              ? 'Tout est terminé dans cette étape.'
              : 'Aucune tâche pour l’instant. Découpez le travail de l’étape en tâches : liées à un critère, elles le cochent une fois terminées.'}
          </p>
          {canComplete ? (
            <Link {...board} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              <Plus aria-hidden />
              Nouvelle tâche
            </Link>
          ) : null}
        </div>
      ) : (
        <>
          <ul aria-label={title} className="border-t">
            {open.slice(0, SHOWN).map((task, index) => {
              const assignee = project.members.find((m) => m.userId === task.assigneeId)
              return (
                <TaskRow
                  key={task.id}
                  task={task}
                  projectId={project.id}
                  assignee={assignee ? { name: assignee.name, image: assignee.image } : null}
                  canComplete={canComplete}
                  onComplete={() => complete({ ...task, projectId: project.id })}
                  className={index > 0 ? 'border-t' : undefined}
                />
              )
            })}
          </ul>
          {scope.length > SHOWN ? (
            <Link
              {...board}
              className="block border-t px-[18px] py-3 text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:underline"
            >
              Voir les {scope.length} tâches {phase ? 'de l’étape' : 'du projet'}
            </Link>
          ) : null}
        </>
      )}
    </section>
  )
}
