import { cn } from '@repo/ui/lib/utils'
import { useQuery } from '@tanstack/react-query'
import { projectAccent, projectsQuery, type PhaseProgress } from '#lib/projects'

/** Past this many phases the arcs get too short to count: one continuous arc instead. */
const MAX_SEGMENTS = 8
const RADIUS = 28
const LENGTH = 2 * Math.PI * RADIUS

/**
 * A project's mark, the "Orbite": its initial, and around it one arc per phase,
 * lit once the phase is validated. Read from the list of projects, so it needs
 * only the project's id; a project not in that list (in the trash) has its
 * initial alone.
 */
export function ProjectMark({
  projectId,
  name,
  ...props
}: { projectId: string; name: string } & Omit<MarkProps, 'name' | 'cover' | 'phases'>) {
  const { data } = useQuery({
    ...projectsQuery,
    select: (projects) => projects.find((project) => project.id === projectId),
  })
  return <Mark name={name} cover={data?.cover} phases={data?.phases} {...props} />
}

interface MarkProps {
  name: string
  /** Index of its cover, which gives its colour; grey without one. */
  cover?: number
  phases?: PhaseProgress
  /** Off where the mark is too small for arcs to read (calendar chips). */
  ring?: boolean
  /** Says the progress to screen readers, where nothing else beside the mark does. */
  labelled?: boolean
  className?: string
}

export function Mark({ name, cover, phases, ring = true, labelled = false, className }: MarkProps) {
  const accent = cover === undefined ? 'var(--muted-foreground)' : projectAccent(cover)
  const initial = name.match(/[\p{L}\p{N}]/u)?.[0]?.toLocaleUpperCase('fr') ?? '?'
  const total = ring ? (phases?.total ?? 0) : 0
  const done = phases?.done ?? 0
  const summary = total
    ? `${done} phase${done > 1 ? 's' : ''} validée${done > 1 ? 's' : ''} sur ${total}`
    : undefined
  return (
    <svg
      viewBox="0 0 64 64"
      data-slot="project-mark"
      className={cn('size-[22px] shrink-0', className)}
      {...(labelled && summary ? { role: 'img', 'aria-label': summary } : { 'aria-hidden': true })}
    >
      {summary ? <title>{summary}</title> : null}
      <circle cx="32" cy="32" r={total ? 20 : 30} fill={accent} fillOpacity={0.24} />
      <text
        x="32"
        y="33"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={total ? 27 : 34}
        fontWeight={600}
        className="fill-foreground"
      >
        {initial}
      </text>
      {total ? <Orbit total={total} done={done} accent={accent} /> : null}
    </svg>
  )
}

function Orbit({ total, done, accent }: { total: number; done: number; accent: string }) {
  const segmented = total <= MAX_SEGMENTS
  const step = LENGTH / (segmented ? total : 1)
  // Round caps reach past each end of an arc: the gap makes room for them.
  const gap = segmented && total > 1 ? 11 : 0
  const arc = (key: number, start: number, length: number, stroke: string) => (
    <circle
      key={key}
      cx="32"
      cy="32"
      r={RADIUS}
      fill="none"
      strokeWidth={6}
      strokeLinecap={length < LENGTH ? 'round' : 'butt'}
      strokeDasharray={`${length} ${LENGTH - length}`}
      strokeDashoffset={-(start + gap / 2)}
      transform="rotate(-90 32 32)"
      className="transition-[stroke] duration-[240ms]"
      style={{ stroke }}
    />
  )
  const pending = 'color-mix(in srgb, var(--foreground) 22%, transparent)'
  if (segmented) {
    return Array.from({ length: total }, (_, index) =>
      arc(index, index * step, step - gap, index < done ? accent : pending),
    )
  }
  return (
    <>
      {arc(0, 0, LENGTH, pending)}
      {done ? arc(1, 0, (LENGTH * done) / total, accent) : null}
    </>
  )
}
