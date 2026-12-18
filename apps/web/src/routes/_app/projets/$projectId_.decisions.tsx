import { Button } from '@repo/ui/components/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@repo/ui/components/empty'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import { Input } from '@repo/ui/components/input'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link, notFound } from '@tanstack/react-router'
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ExternalLink,
  Flag,
  Link2,
  Search,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { Shortcut } from '#components/shortcut'
import { UserAvatar } from '#components/user-avatar'
import { ApiError } from '#lib/api'
import { useKeyShortcut } from '#lib/key-shortcut'
import {
  copyMeetingLink,
  dayOf,
  decisionsQuery,
  monthOf,
  plain,
  type ProjectDecision,
} from '#lib/meetings'
import { projectQuery } from '#lib/projects'

export const Route = createFileRoute('/_app/projets/$projectId_/decisions')({
  staticData: { title: 'Projets' },
  loader: async ({ context, params }) => {
    try {
      const [project] = await Promise.all([
        context.queryClient.ensureQueryData(projectQuery(params.projectId)),
        context.queryClient.ensureQueryData(decisionsQuery(params.projectId)),
      ])
      return { crumb: project.name, section: 'Décisions' }
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) throw notFound()
      throw error
    }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: `Décisions · ${loaderData?.crumb ?? 'Projet'} · Ariane` }],
  }),
  notFoundComponent: () => (
    <div className="px-7 py-10 text-sm text-muted-foreground">
      Ce projet n’existe pas ou ne vous est pas visible.{' '}
      <Link to="/" className="text-foreground underline underline-offset-4">
        Retour à l’accueil
      </Link>
    </div>
  ),
  component: DecisionsPage,
})

const monthLabel = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' })
const weekdayLabel = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' })

type Meeting = ProjectDecision['meeting']

/** The decisions as the page lays them out: by month, then by meeting, in the order they come. */
function layout(decisions: ProjectDecision[]) {
  const months: {
    key: string
    label: string
    meetings: { meeting: Meeting; items: ProjectDecision[] }[]
  }[] = []
  for (const decision of decisions) {
    const date = new Date(decision.meeting.startsAt)
    const key = `${date.getFullYear()}-${date.getMonth()}`
    let month = months.find((m) => m.key === key)
    if (!month) {
      month = { key, label: monthLabel.format(date), meetings: [] }
      months.push(month)
    }
    let group = month.meetings.find((m) => m.meeting.id === decision.meeting.id)
    if (!group) {
      group = { meeting: decision.meeting, items: [] }
      month.meetings.push(group)
    }
    group.items.push(decision)
  }
  return months
}

/** "Mer. · 4 participants". */
function meetingNote(meeting: Meeting) {
  const day = weekdayLabel.format(new Date(meeting.startsAt)).replace('.', '')
  const people = meeting.participants
  return `${day.charAt(0).toUpperCase()}${day.slice(1)}${
    people > 0 ? ` · ${people} participant${people > 1 ? 's' : ''}` : ''
  }`
}

/** The choice that lifts a filter (a radio item needs a value of its own). */
const ALL = '__all'

/** A filter of the list: a button that says what it holds, a menu to change it. */
function Filter({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
}) {
  const chosen = options.find((o) => o.value === value)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            aria-label={`${label}${chosen ? ` : ${chosen.label}` : ''}`}
            className={chosen ? 'max-w-48' : undefined}
          />
        }
      >
        <span className="truncate">{chosen ? chosen.label : label}</span>
        <ChevronDown aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuRadioGroup
          value={value || ALL}
          onValueChange={(next) => onChange(next === ALL ? '' : String(next))}
        >
          <DropdownMenuRadioItem value={ALL} closeOnClick>
            Tous
          </DropdownMenuRadioItem>
          {options.length > 0 ? <DropdownMenuSeparator /> : null}
          {options.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value} closeOnClick>
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * Every decision of every meeting of the project, after the Décisions mockup
 * (docs/adr/0009-comptes-rendus.md, point 9): found again months later, each one leading
 * back to its meeting.
 */
function DecisionsPage() {
  const { projectId } = Route.useParams()
  const { data } = useQuery(decisionsQuery(projectId))
  const [query, setQuery] = useState('')
  const [author, setAuthor] = useState('')
  const [meetingId, setMeetingId] = useState('')
  const field = useRef<HTMLInputElement>(null)
  useKeyShortcut('/', () => field.current?.focus())

  const all = data?.decisions ?? []
  const needle = plain(query.trim())
  const shown = all.filter(
    (d) =>
      (!author || d.authorName === author) &&
      (!meetingId || d.meeting.id === meetingId) &&
      (!needle || plain(`${d.body} ${d.meeting.title} ${d.authorName ?? ''}`).includes(needle)),
  )
  const filtering = Boolean(needle || author || meetingId)
  const authors = [...new Set(all.flatMap((d) => (d.authorName ? [d.authorName] : [])))].sort()
  const meetings = [...new Map(all.map((d) => [d.meeting.id, d.meeting])).values()]

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[760px] px-5 pt-7 pb-16 sm:px-6">
        <Link
          to="/projets/$projectId/comptes-rendus"
          params={{ projectId }}
          className="-ml-1 inline-flex items-center gap-1 rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <ChevronLeft aria-hidden className="size-4" />
          Comptes rendus
        </Link>
        <h1 className="mt-3 text-[26px] font-bold tracking-tight">Décisions du projet</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Tout ce qui a été décidé en réunion, de la plus récente à la plus ancienne.
        </p>

        {all.length === 0 ? (
          <Empty className="mx-auto mt-10 max-w-sm border-0">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Flag />
              </EmptyMedia>
              <EmptyTitle>Aucune décision</EmptyTitle>
              <EmptyDescription>
                Une décision se note dans un compte rendu, avec D. Elle se retrouve ici, avec toutes
                les autres.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button
                variant="outline"
                render={<Link to="/projets/$projectId/comptes-rendus" params={{ projectId }} />}
                nativeButton={false}
              >
                Aller aux comptes rendus
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <div className="relative max-w-[380px] min-w-60 flex-1">
                <Search
                  aria-hidden
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  ref={field}
                  type="search"
                  aria-label="Rechercher une décision"
                  placeholder="Rechercher une décision"
                  className="px-9"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape' && query) {
                      event.preventDefault()
                      event.stopPropagation()
                      setQuery('')
                    }
                  }}
                />
                {query ? null : (
                  <Shortcut
                    keys={['/']}
                    className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2"
                  />
                )}
              </div>
              <Filter
                label="Proposée par"
                value={author}
                options={authors.map((name) => ({ value: name, label: name }))}
                onChange={setAuthor}
              />
              <Filter
                label="Réunion"
                value={meetingId}
                options={meetings.map((m) => ({
                  value: m.id,
                  label: `${m.title}, ${dayOf(m.startsAt)} ${monthOf(m.startsAt)}`,
                }))}
                onChange={setMeetingId}
              />
              <p
                role="status"
                className="num ml-auto text-sm whitespace-nowrap text-muted-foreground"
              >
                {filtering
                  ? `${shown.length} sur ${all.length}`
                  : `${all.length} décision${all.length > 1 ? 's' : ''}`}
              </p>
            </div>

            {shown.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                Aucune décision ne correspond.
              </p>
            ) : (
              layout(shown).map((month) => (
                <section key={month.key} aria-label={month.label} className="mt-8">
                  <div className="mb-3 flex items-center gap-3">
                    <h2 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                      {month.label}
                    </h2>
                    <span aria-hidden className="h-px flex-1 bg-border" />
                    <span className="num text-xs text-muted-foreground">
                      {month.meetings.reduce((n, m) => n + m.items.length, 0)}
                    </span>
                  </div>
                  <div className="flex flex-col gap-3">
                    {month.meetings.map(({ meeting, items }) => (
                      <section
                        key={meeting.id}
                        aria-label={`${meeting.title}, ${dayOf(meeting.startsAt)} ${monthOf(meeting.startsAt)}`}
                        className="overflow-hidden rounded-xl border bg-card"
                      >
                        <header className="flex items-center gap-3 border-b px-4 py-3">
                          <span className="w-11 flex-none rounded-lg border py-0.5 text-center">
                            <span className="num block text-base leading-tight font-semibold">
                              {dayOf(meeting.startsAt)}
                            </span>
                            <span className="block text-[10px] tracking-wide text-muted-foreground uppercase">
                              {monthOf(meeting.startsAt)}
                            </span>
                          </span>
                          <div className="min-w-0 flex-1">
                            <Link
                              to="/projets/$projectId/comptes-rendus"
                              params={{ projectId }}
                              search={{ reunion: meeting.id }}
                              className="block truncate rounded-sm text-sm font-semibold outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
                            >
                              {meeting.title}
                            </Link>
                            <span className="text-xs text-muted-foreground">
                              {meetingNote(meeting)}
                            </span>
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-muted-foreground"
                            render={
                              <Link
                                to="/projets/$projectId/comptes-rendus"
                                params={{ projectId }}
                                search={{ reunion: meeting.id }}
                              />
                            }
                            nativeButton={false}
                          >
                            Ouvrir
                            <ArrowRight aria-hidden />
                          </Button>
                        </header>
                        <ul className="divide-y">
                          {items.map((decision, position) => (
                            <li
                              key={decision.id}
                              className="group relative grid grid-cols-[24px_1fr] gap-x-3 gap-y-2.5 px-4 py-3.5 hover:bg-foreground/[0.03]"
                            >
                              <span
                                aria-hidden
                                className="num flex size-6 items-center justify-center rounded-full bg-violet-500/15 text-xs font-medium text-violet-300"
                              >
                                {position + 1}
                              </span>
                              <p className="min-w-0 pr-16 text-[15px] leading-6 break-words">
                                {decision.body}
                              </p>
                              {decision.authorName ? (
                                <>
                                  <UserAvatar
                                    name={decision.authorName}
                                    image={decision.authorImage}
                                    size="sm"
                                  />
                                  <p className="flex items-center text-xs text-muted-foreground">
                                    Proposée par {decision.authorName}
                                  </p>
                                </>
                              ) : null}
                              <div className="absolute top-2.5 right-3 hidden gap-0.5 rounded-lg border bg-secondary p-0.5 group-focus-within:flex group-hover:flex">
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label="Copier le lien de la réunion"
                                  title="Copier le lien"
                                  onClick={() => void copyMeetingLink(projectId, meeting.id)}
                                >
                                  <Link2 aria-hidden />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label="Voir dans le compte rendu"
                                  title="Voir dans le compte rendu"
                                  render={
                                    <Link
                                      to="/projets/$projectId/comptes-rendus"
                                      params={{ projectId }}
                                      search={{ reunion: meeting.id }}
                                    />
                                  }
                                  nativeButton={false}
                                >
                                  <ExternalLink aria-hidden />
                                </Button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ))}
                  </div>
                </section>
              ))
            )}
          </>
        )}
      </div>
    </div>
  )
}
