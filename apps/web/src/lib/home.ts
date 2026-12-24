import {
  localDay,
  projectHealth,
  type PhaseStatus,
  type ProjectHealth,
  type ProjectIcon,
} from '@repo/core'
import { queryOptions } from '@tanstack/react-query'
import { api } from './api'
import { PROJECTS_KEY } from './projects'
import { dueLabel, type AssignedTask } from './tasks'

// Shapes of /api/projects/home (apps/api/src/routes/home.ts).

export interface HomeProject {
  id: string
  name: string
  code: string
  icon: ProjectIcon
  cover: number
  endDate: string | null
  phases: { id: string; name: string; status: PhaseStatus; endDate: string | null }[]
}

export interface HomeData {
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
  tasks: AssignedTask[],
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
    .sort((a, b) => HEALTH_ORDER[a.health] - HEALTH_ORDER[b.health] || b.open - a.open)
}
