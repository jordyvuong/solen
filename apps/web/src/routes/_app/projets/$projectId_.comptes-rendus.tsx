import { Button } from '@repo/ui/components/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@repo/ui/components/empty'
import { cn } from '@repo/ui/lib/utils'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link, notFound } from '@tanstack/react-router'
import { ChevronLeft, Flag, Plus } from 'lucide-react'
import { useState } from 'react'
import { MinutesIcon } from '#components/icons'
import { MeetingDialog } from '#components/meeting-dialog'
import { MeetingView } from '#components/meeting-view'
import { Shortcut } from '#components/shortcut'
import { ApiError } from '#lib/api'
import { useKeyShortcut } from '#lib/key-shortcut'
import {
  dayOf,
  groupOf,
  GROUP_LABEL,
  meetingsQuery,
  momentOf,
  monthOf,
  summaryOf,
  type MeetingGroup,
  type MeetingSummary,
} from '#lib/meetings'
import { projectQuery } from '#lib/projects'

export const Route = createFileRoute('/_app/projets/$projectId_/comptes-rendus')({
  staticData: { title: 'Projets' },
  // `?reunion=<id>` opens a meeting; `?nouvelle=true` opens the box that plans one (Ctrl K).
  validateSearch: (search: Record<string, unknown>): { reunion?: string; nouvelle?: true } => {
    const reunion =
      typeof search.reunion === 'string' && search.reunion ? search.reunion : undefined
    return {
      ...(reunion && { reunion }),
      ...(String(search.nouvelle) === 'true' && { nouvelle: true as const }),
    }
  },
  loader: async ({ context, params }) => {
    try {
      const [project] = await Promise.all([
        context.queryClient.ensureQueryData(projectQuery(params.projectId)),
        context.queryClient.ensureQueryData(meetingsQuery(params.projectId)),
      ])
      return { crumb: project.name, section: 'Comptes rendus' }
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) throw notFound()
      throw error
    }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: `Comptes rendus · ${loaderData?.crumb ?? 'Projet'} · Ariane` }],
  }),
  notFoundComponent: () => (
    <div className="px-7 py-10 text-sm text-muted-foreground">
      Ce projet n’existe pas ou ne vous est pas visible.{' '}
      <Link to="/" className="text-foreground underline underline-offset-4">
        Retour à l’accueil
      </Link>
    </div>
  ),
  component: MinutesPage,
})

const GROUPS: MeetingGroup[] = ['upcoming', 'week', 'older']

/** The meeting to show when none is chosen: the one under way, else the next, else the last. */
function defaultMeeting(meetings: MeetingSummary[]) {
  const live = meetings.find((m) => momentOf(m, new Date()) === 'live')
  if (live) return live
  const next = meetings
    .filter((m) => momentOf(m, new Date()) === 'upcoming')
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0]
  return next ?? meetings[0]
}

/**
 * The meetings of a project and the one open (docs/adr/0009-comptes-rendus.md, mockup
 * "Comptes rendus"): the list on the left, the minutes on the right.
 */
function MinutesPage() {
  const { projectId } = Route.useParams()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data } = useQuery(meetingsQuery(projectId))
  const [planning, setPlanning] = useState(Boolean(search.nouvelle))
  const meetings = data?.meetings ?? []
  const canEdit = data?.canEdit ?? false
  const [now] = useState(() => new Date())
  useKeyShortcut('n', () => setPlanning(true), canEdit && !planning)

  const shown = meetings.find((m) => m.id === search.reunion) ?? defaultMeeting(meetings)
  const open = (id: string | undefined) =>
    void navigate({ search: id ? { reunion: id } : {}, replace: !id })

  const dialog = (
    <MeetingDialog
      projectId={projectId}
      open={planning}
      onOpenChange={(value) => {
        setPlanning(value)
        if (!value && search.nouvelle)
          void navigate({ search: { reunion: search.reunion }, replace: true })
      }}
      onCreated={open}
    />
  )

  // None yet: one way in, in the middle of the page.
  if (meetings.length === 0) {
    return (
      <main className="flex h-full min-h-0" aria-labelledby="minutes-title">
        <h1 id="minutes-title" className="sr-only">
          Comptes rendus
        </h1>
        <Empty className="m-auto max-w-sm border-0">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <MinutesIcon />
            </EmptyMedia>
            <EmptyTitle>Aucune réunion</EmptyTitle>
            <EmptyDescription>
              Planifiez une réunion, préparez son ordre du jour, puis gardez ses décisions et ses
              actions au même endroit que le projet.
            </EmptyDescription>
          </EmptyHeader>
          {canEdit ? (
            <EmptyContent>
              <Button onClick={() => setPlanning(true)}>
                <Plus aria-hidden />
                Nouvelle réunion
                <Shortcut keys={['N']} />
              </Button>
            </EmptyContent>
          ) : null}
        </Empty>
        {dialog}
      </main>
    )
  }
  return (
    <div className="flex h-full min-h-0">
      <aside
        aria-label="Réunions"
        className={cn(
          'flex min-h-0 w-full flex-none flex-col border-r md:w-[280px]',
          search.reunion && 'max-md:hidden',
        )}
      >
        <div className="flex h-16 flex-none items-center justify-between gap-2 px-4">
          <h1 className="text-[17px] font-semibold whitespace-nowrap">Comptes rendus</h1>
          {canEdit ? (
            <Button
              variant="outline"
              size="sm"
              aria-label="Nouvelle réunion"
              aria-keyshortcuts="N"
              title="Nouvelle réunion (N)"
              onClick={() => setPlanning(true)}
            >
              <Plus aria-hidden />
              Réunion
            </Button>
          ) : null}
        </div>
        <nav aria-label="Liste des réunions" className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-4">
          {GROUPS.map((group) => {
            const items = meetings.filter((m) => groupOf(m, now) === group)
            if (items.length === 0) return null
            return (
              <div key={group}>
                <h2 className="px-2.5 pt-4 pb-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  {GROUP_LABEL[group]}
                </h2>
                <ul className="flex flex-col gap-px">
                  {items.map((meeting) => (
                    <li key={meeting.id}>
                      <MeetingRow
                        meeting={meeting}
                        now={now}
                        current={shown?.id === meeting.id}
                        onOpen={() => open(meeting.id)}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            )
          })}
        </nav>
        <div className="flex-none border-t px-4 py-3">
          <Link
            to="/projets/$projectId/decisions"
            params={{ projectId }}
            className="flex items-center gap-2 rounded-sm text-[13px] text-foreground-2 outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <Flag aria-hidden className="size-4 text-violet-400" />
            Décisions du projet
            <span className="num ml-auto text-muted-foreground">
              {meetings.reduce((total, m) => total + m.decisions, 0)}
            </span>
          </Link>
        </div>
      </aside>

      <main
        className={cn('flex min-h-0 min-w-0 flex-1 flex-col', !search.reunion && 'max-md:hidden')}
      >
        {search.reunion ? (
          <Link
            to="/projets/$projectId/comptes-rendus"
            params={{ projectId }}
            search={{}}
            className="flex h-10 flex-none items-center gap-1.5 border-b px-4 text-sm text-muted-foreground md:hidden"
          >
            <ChevronLeft aria-hidden className="size-4" />
            Toutes les réunions
          </Link>
        ) : null}
        {shown ? (
          <MeetingView
            key={shown.id}
            projectId={projectId}
            meetingId={shown.id}
            onDeleted={() => open(undefined)}
            onOpen={open}
          />
        ) : null}
      </main>

      {dialog}
    </div>
  )
}

function MeetingRow({
  meeting,
  now,
  current,
  onOpen,
}: {
  meeting: MeetingSummary
  now: Date
  current: boolean
  onOpen: () => void
}) {
  const live = momentOf(meeting, now) === 'live'
  return (
    <button
      type="button"
      aria-current={current ? 'true' : undefined}
      onClick={onOpen}
      className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left outline-none hover:bg-foreground/5 focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-[current=true]:bg-secondary"
    >
      <span className="w-10 flex-none rounded-lg border py-0.5 text-center">
        <span className="num block text-[15px] leading-tight font-semibold">
          {dayOf(meeting.startsAt)}
        </span>
        <span className="block text-[10px] tracking-wide text-muted-foreground uppercase">
          {monthOf(meeting.startsAt)}
        </span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium">{meeting.title}</span>
        <span
          className={cn(
            'mt-0.5 flex items-center gap-1.5 text-xs',
            live ? 'text-red-300' : 'text-muted-foreground',
          )}
        >
          {live ? <i aria-hidden className="size-1.5 rounded-full bg-destructive" /> : null}
          {summaryOf(meeting, now)}
        </span>
      </span>
    </button>
  )
}
