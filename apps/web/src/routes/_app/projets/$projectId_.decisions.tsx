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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, notFound } from '@tanstack/react-router'
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ExternalLink,
  Flag,
  Link2,
  Search,
  Trash2,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { SlackIcon } from '#components/icons'
import { Shortcut } from '#components/shortcut'
import { UserAvatar } from '#components/user-avatar'
import { api, ApiError } from '#lib/api'
import { useKeyShortcut } from '#lib/key-shortcut'
import { errorMessage } from '#lib/messages'
import {
  copyMeetingLink,
  dayOf,
  decisionsQuery,
  meetingsKey,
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
    meta: [{ title: `Décisions · ${loaderData?.crumb ?? 'Projet'} · Solen` }],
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

type Meeting = NonNullable<ProjectDecision['meeting']>

/** What stands together: the decisions of a meeting, or those kept the same day in a channel. */
interface Group {
  key: string
  date: string
  meeting: Meeting | null
  channelName: string | null
  items: ProjectDecision[]
}

/** The decisions as the page lays them out: by month, then by group, in the order they come. */
function layout(decisions: ProjectDecision[]) {
  const months: { key: string; label: string; groups: Group[] }[] = []
  for (const decision of decisions) {
    const at = decision.meeting?.startsAt ?? decision.createdAt
    const date = new Date(at)
    const key = `${date.getFullYear()}-${date.getMonth()}`
    let month = months.find((m) => m.key === key)
    if (!month) {
      month = { key, label: monthLabel.format(date), groups: [] }
      months.push(month)
    }
    const groupKey =
      decision.meeting?.id ?? `${decision.source?.channelName ?? ''}:${date.toDateString()}`
    let group = month.groups.find((g) => g.key === groupKey)
    if (!group) {
      group = {
        key: groupKey,
        date: at,
        meeting: decision.meeting,
        channelName: decision.source?.channelName ?? null,
        items: [],
      }
      month.groups.push(group)
    }
    group.items.push(decision)
  }
  return months
}

function sourceOf(decision: ProjectDecision) {
  return decision.meeting?.id ?? `# ${decision.source?.channelName ?? ''}`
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
 * Every decision of every meeting of the project
 * (docs/adr/0009-comptes-rendus.md, point 9): found again months later, each one leading
 * back to its meeting.
 */
function DecisionsPage() {
  const { projectId } = Route.useParams()
  const { data } = useQuery(decisionsQuery(projectId))
  const [query, setQuery] = useState('')
  const [author, setAuthor] = useState('')
  // Where it was said: a meeting's id, or "#channel" for Slack.
  const [source, setSource] = useState('')
  const field = useRef<HTMLInputElement>(null)
  useKeyShortcut('/', () => field.current?.focus())

  const all = data?.decisions ?? []
  const needle = plain(query.trim())
  const shown = all.filter(
    (d) =>
      (!author || d.authorName === author) &&
      (!source || sourceOf(d) === source) &&
      (!needle ||
        plain(
          `${d.body} ${d.meeting?.title ?? d.source?.channelName} ${d.authorName ?? ''} ${d.source?.text ?? ''}`,
        ).includes(needle)),
  )
  const filtering = Boolean(needle || author || source)
  const authors = [...new Set(all.flatMap((d) => (d.authorName ? [d.authorName] : [])))].sort()
  const sources = [
    ...new Map(
      all.map((d) => [
        sourceOf(d),
        d.meeting
          ? `${d.meeting.title}, ${dayOf(d.meeting.startsAt)} ${monthOf(d.meeting.startsAt)}`
          : sourceOf(d),
      ]),
    ),
  ].map(([value, label]) => ({ value, label }))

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
          Tout ce qui a été décidé, de la plus récente à la plus ancienne.
        </p>

        {all.length === 0 ? (
          <Empty className="mx-auto mt-10 max-w-sm border-0">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Flag />
              </EmptyMedia>
              <EmptyTitle>Aucune décision</EmptyTitle>
              <EmptyDescription>
                Une décision se note dans un compte rendu, avec D, ou se garde depuis un message
                Slack. Elle se retrouve ici.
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
              <Filter label="Source" value={source} options={sources} onChange={setSource} />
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
                      {month.groups.reduce((n, g) => n + g.items.length, 0)}
                    </span>
                  </div>
                  <div className="flex flex-col gap-3">
                    {month.groups.map((group) => (
                      <DecisionGroup
                        key={group.key}
                        projectId={projectId}
                        group={group}
                        canEdit={data?.canEdit ?? false}
                      />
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

function DecisionGroup({
  projectId,
  group,
  canEdit,
}: {
  projectId: string
  group: Group
  canEdit: boolean
}) {
  const { meeting, items, date } = group
  const title = meeting?.title ?? `# ${group.channelName}`
  const queryClient = useQueryClient()
  // Only for a decision kept from Slack: a meeting's ones are removed in its notes.
  const remove = useMutation({
    mutationFn: (id: string) => api(`/projects/${projectId}/decisions/${id}`, { method: 'DELETE' }),
    onError: (error) => toast.error(errorMessage(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: meetingsKey(projectId) }),
  })

  return (
    <section
      aria-label={`${title}, ${dayOf(date)} ${monthOf(date)}`}
      className="overflow-hidden rounded-xl border bg-card"
    >
      <header className="flex items-center gap-3 border-b px-4 py-3">
        <span className="w-11 flex-none rounded-lg border py-0.5 text-center">
          <span className="num block text-base leading-tight font-semibold">{dayOf(date)}</span>
          <span className="block text-[10px] tracking-wide text-muted-foreground uppercase">
            {monthOf(date)}
          </span>
        </span>
        <div className="min-w-0 flex-1">
          {meeting ? (
            <Link
              to="/projets/$projectId/comptes-rendus"
              params={{ projectId }}
              search={{ reunion: meeting.id }}
              className="block truncate rounded-sm text-sm font-semibold outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {title}
            </Link>
          ) : (
            <span className="flex items-center gap-1.5 text-sm font-semibold">
              <SlackIcon className="size-3.5" />
              <span className="truncate">{title}</span>
            </span>
          )}
          <span className="text-xs text-muted-foreground">
            {meeting ? meetingNote(meeting) : 'Dans Slack'}
          </span>
        </div>
        {meeting ? (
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
        ) : null}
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
            <div className="min-w-0 pr-16">
              <p className="text-[15px] leading-6 break-words">{decision.body}</p>
              {decision.source ? (
                <blockquote className="mt-1.5 border-l-2 pl-2.5 text-[13px] break-words text-muted-foreground">
                  « {decision.source.text} »
                  {decision.source.authorName ? ` — ${decision.source.authorName}` : null}
                </blockquote>
              ) : null}
            </div>
            {decision.authorName ? (
              <>
                <UserAvatar name={decision.authorName} image={decision.authorImage} size="sm" />
                <p className="flex items-center text-xs text-muted-foreground">
                  {decision.source ? 'Gardée' : 'Proposée'} par {decision.authorName}
                </p>
              </>
            ) : null}
            <div className="absolute top-2.5 right-3 flex gap-0.5 rounded-lg border bg-secondary p-0.5 group-focus-within:flex group-hover:flex pointer-fine:hidden">
              {meeting ? (
                <>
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
                </>
              ) : decision.source ? (
                <>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Voir le message dans Slack"
                    title="Voir dans Slack"
                    render={<a href={decision.source.permalink} target="_blank" rel="noreferrer" />}
                    nativeButton={false}
                  >
                    <ExternalLink aria-hidden />
                  </Button>
                  {canEdit ? (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Retirer cette décision"
                      title="Retirer"
                      disabled={remove.isPending}
                      onClick={() => remove.mutate(decision.id)}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  ) : null}
                </>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
