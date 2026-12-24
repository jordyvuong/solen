import {
  localDay,
  projectHealth,
  type PhaseStatus,
  type ProjectHealth,
  type ProjectIcon,
  type ProjectRole,
  type ProjectStatus,
  type TaskStatus,
} from '@repo/core'
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from './api'
import { errorMessage } from './messages'
import { PROJECTS_KEY } from './projects'
import { dueLabel, type AssignedTask } from './tasks'

// Shapes of /api/projects/home (apps/api/src/routes/home.ts).

export interface HomeProject {
  id: string
  name: string
  code: string
  icon: ProjectIcon
  cover: number
  /** The caller is its project manager. */
  managed: boolean
  status: ProjectStatus
  client: string | null
  /** Its project managers' names; only sent to the direction, as `missing` below. */
  managers: string[]
  endDate: string | null
  phases: {
    id: string
    name: string
    status: PhaseStatus
    endDate: string | null
    /** Criteria of the phase still to check. */
    missing: number
  }[]
}

export interface TeamTask {
  id: string
  key: string
  title: string
  status: TaskStatus
  dueDate: string | null
  assigneeId: string | null
  completedAt: string | null
  projectId: string
  projectName: string
}

export interface TeamMember {
  projectId: string
  userId: string
  name: string
  image: string | null
  role: ProjectRole
}

export interface PassedPhase {
  id: string
  projectId: string
  phaseName: string
  at: string
}

export interface HomeData {
  /** The phases passed lately; null for who is not the direction. */
  passed: PassedPhase[] | null
  /** Of the projects the caller manages; empty for who manages none. */
  team: { tasks: TeamTask[]; members: TeamMember[] }
  projects: HomeProject[]
  /** When the caller finished their tasks of the last two weeks. */
  completed: string[]
}

/** Under the projects' key: a project change (realtime.ts) refreshes it too. */
export const homeQuery = queryOptions({
  queryKey: [...PROJECTS_KEY, 'home'],
  queryFn: () => api<HomeData>('/projects/home'),
})

export const currentPhase = (project: HomeProject) =>
  project.phases.find((phase) => phase.status !== 'done' && phase.status !== 'upcoming')

export interface ProjectLine extends HomeProject {
  health: ProjectHealth
  open: number
  late: number
}

const HEALTH_ORDER: Record<ProjectHealth, number> = { at_risk: 0, watch: 1, on_track: 2 }

/** The user's projects, those that need them first. */
export function projectLines(
  projects: HomeProject[],
  tasks: Pick<AssignedTask, 'projectId' | 'dueDate' | 'status'>[],
  today = localDay(new Date()),
): ProjectLine[] {
  return projects
    .map((project) => {
      const mine = tasks.filter((task) => task.projectId === project.id)
      const late = mine.filter(
        (task) => task.dueDate && dueLabel(task.dueDate, task.status, today).late,
      ).length
      const health = projectHealth({
        today,
        endDate: project.endDate,
        phaseEndDate: currentPhase(project)?.endDate ?? null,
        lateTasks: late,
      })
      return { ...project, health, open: mine.length, late }
    })
    .sort(
      (a, b) =>
        HEALTH_ORDER[a.health] - HEALTH_ORDER[b.health] || b.late - a.late || b.open - a.open,
    )
}

/** Gives a task to someone from the home page: at once on screen, undone if refused. */
export function useAssign() {
  const queryClient = useQueryClient()
  const key = homeQuery.queryKey
  return useMutation({
    mutationFn: ({ task, assigneeId }: { task: TeamTask; assigneeId: string }) =>
      api(`/projects/${task.projectId}/tasks/${task.id}`, {
        method: 'PATCH',
        body: { assigneeId },
      }),
    onMutate: async ({ task, assigneeId }) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData(key)
      queryClient.setQueryData(key, (data) =>
        data
          ? {
              ...data,
              team: {
                ...data.team,
                tasks: data.team.tasks.map((t) => (t.id === task.id ? { ...t, assigneeId } : t)),
              },
            }
          : data,
      )
      return { previous }
    },
    onError: (error, _change, context) => {
      queryClient.setQueryData(key, context?.previous)
      toast.error(errorMessage(error))
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: PROJECTS_KEY }),
  })
}

/** Why a project needs attention: "Échéance dépassée", "2 tâches en retard". */
export const exposure = (project: ProjectLine) =>
  project.health === 'at_risk'
    ? 'Échéance dépassée'
    : `${project.late} tâche${project.late > 1 ? 's' : ''} en retard`
