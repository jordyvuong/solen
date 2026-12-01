import { ProjectIcon } from '#components/project-icon'
import { formatSize } from '#lib/files'
import type { StorageView } from '#lib/storage'

/** One colour per project (the heaviest first), then grey for what is not a project's. */
const PROJECT_COLORS = ['#3B82F6', '#10B981', '#F59E0B', '#A855F7', '#EC4899']
const OLD_VERSIONS = '#8B8B94'
const OTHER_PROJECTS = '#64748B'
const OTHER_USES = '#52525B'
/** Share of a disk in use from which the settings warn (DISK_ALERT_RATIO of @repo/core). */
const ALERT_AT = 80

interface Part {
  key: string
  label: string
  bytes: number
  color: string
  icon?: React.ReactNode
}

/**
 * The room the files take (mockup "Stockage"): the figure, a bar cut by project, and
 * what each part weighs. On the disk of the server the bar spans the whole disk, with
 * the free room hatched and the alert mark; elsewhere there is no capacity to show.
 */
export function StorageUsage({ view }: { view: StorageView }) {
  const { usage, disk } = view

  const shown = usage.projects.slice(0, PROJECT_COLORS.length)
  const rest = usage.projects.slice(PROJECT_COLORS.length).reduce((sum, p) => sum + p.bytes, 0)
  const parts: Part[] = shown.map((project, index) => ({
    key: project.id,
    label: project.name,
    bytes: project.bytes,
    color: PROJECT_COLORS[index]!,
    icon: <ProjectIcon icon={project.icon} className="size-3 shrink-0" />,
  }))
  if (rest > 0) {
    parts.push({ key: 'rest', label: 'Autres projets', bytes: rest, color: OTHER_PROJECTS })
  }
  if (usage.oldVersionsBytes > 0) {
    parts.push({
      key: 'old',
      label: 'Anciennes versions',
      bytes: usage.oldVersionsBytes,
      color: OLD_VERSIONS,
    })
  }
  // The disk also holds what is not Ariane's: said, not hidden in the free room.
  const others = disk ? Math.max(0, disk.totalBytes - disk.freeBytes - usage.bytes) : 0
  if (others > 0) {
    parts.push({
      key: 'others',
      label: 'Autres usages du disque',
      bytes: others,
      color: OTHER_USES,
    })
  }

  const summary = disk
    ? `${formatSize(usage.bytes)} utilisés sur ${formatSize(disk.totalBytes)}`
    : `${formatSize(usage.bytes)} utilisés`

  return (
    <section
      aria-label="Espace utilisé"
      className="flex flex-col gap-4 rounded-xl border bg-card p-5"
    >
      <div className="flex items-baseline gap-2.5">
        <span className="text-[30px] leading-none font-semibold tracking-[-0.03em] tabular-nums">
          {formatSize(usage.bytes)}
        </span>
        <span className="text-sm text-muted-foreground">
          {disk ? `utilisés sur ${formatSize(disk.totalBytes)}` : 'utilisés'}
        </span>
      </div>

      <div className="relative">
        <div
          role="img"
          aria-label={summary}
          className="flex h-3 gap-0.5 overflow-hidden rounded-md bg-muted"
        >
          {parts.map((part) => (
            <span
              key={part.key}
              style={{ flex: part.bytes, background: part.color }}
              className="min-w-[3px]"
            />
          ))}
          {disk && disk.freeBytes > 0 ? (
            <span style={{ flex: disk.freeBytes }} className="hatch" />
          ) : null}
        </div>
        {disk ? (
          <>
            <span
              aria-hidden
              style={{ left: `${ALERT_AT}%` }}
              className="absolute -top-1 -bottom-1 w-0.5 rounded-[1px] bg-foreground-2"
            />
            <span
              aria-hidden
              style={{ left: `${ALERT_AT}%` }}
              className="absolute top-[18px] -translate-x-1/2 text-[11px] whitespace-nowrap text-muted-foreground"
            >
              alerte à {ALERT_AT} %
            </span>
          </>
        ) : null}
      </div>

      {parts.length > 0 ? (
        <ul
          aria-label="Détail de l’espace utilisé"
          className={`grid gap-x-8 gap-y-2 sm:grid-cols-2 ${disk ? 'mt-3.5' : ''}`}
        >
          {parts.map((part) => (
            <li key={part.key} className="flex items-center gap-2.5 text-[13px]">
              <i
                aria-hidden
                style={{ background: part.color }}
                className="size-2 flex-none rounded-[2px]"
              />
              <span className="flex min-w-0 flex-1 items-center gap-[7px] text-foreground-2">
                {part.icon}
                <span className="truncate">{part.label}</span>
              </span>
              <span className="tabular-nums">{formatSize(part.bytes)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
