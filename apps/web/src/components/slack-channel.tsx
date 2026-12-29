import { Button } from '@repo/ui/components/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@repo/ui/components/command'
import { Popover, PopoverContent, PopoverTrigger } from '@repo/ui/components/popover'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactElement, type ReactNode } from 'react'
import { toast } from 'sonner'
import { SlackIcon } from '#components/icons'
import { api } from '#lib/api'
import { errorMessage } from '#lib/messages'
import {
  projectSlackQuery,
  slackChannelsQuery,
  slackQuery,
  SLACK_KEY,
  type ProjectSlack,
} from '#lib/slack'

/**
 * Links a channel to a project, or unlinks it. Optimistic, on both readings of it
 * (the project's button, the list in settings): a refusal puts the old one back.
 */
function useLinkChannel(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (channel: ProjectSlack['channel']) =>
      api<ProjectSlack>(`/projects/${projectId}/slack`, {
        method: 'PUT',
        body: { channelId: channel?.id ?? null },
      }),
    onMutate: async (channel) => {
      const { queryKey } = projectSlackQuery(projectId)
      await queryClient.cancelQueries({ queryKey: SLACK_KEY })
      const previous = queryClient.getQueryData(queryKey)
      const settings = queryClient.getQueryData(slackQuery.queryKey)
      if (previous) queryClient.setQueryData(queryKey, { ...previous, channel })
      if (settings) {
        queryClient.setQueryData(slackQuery.queryKey, {
          ...settings,
          projects: settings.projects.map((project) =>
            project.id === projectId
              ? { ...project, channelId: channel?.id ?? null, channelName: channel?.name ?? null }
              : project,
          ),
        })
      }
      return { previous, settings }
    },
    onError: (error, _channel, context) => {
      if (context?.previous) {
        queryClient.setQueryData(projectSlackQuery(projectId).queryKey, context.previous)
      }
      if (context?.settings) queryClient.setQueryData(slackQuery.queryKey, context.settings)
      toast.error(errorMessage(error))
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: SLACK_KEY }),
  })
}

/** The channels Solen sees, searchable, in a popover opened by `trigger`. */
export function ChannelList({
  projectId,
  selected,
  trigger,
  children,
  onChoose,
  onRemove,
  note,
}: {
  projectId: string
  /** The id of the channel ticked in the list. */
  selected: string | undefined
  trigger: ReactElement
  children: ReactNode
  onChoose: (channel: { id: string; name: string }) => void
  /** Offers to unlink, when there is something to unlink. */
  onRemove?: () => void
  /** What choosing here does, under the list. */
  note: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const channels = useQuery({ ...slackChannelsQuery(projectId), enabled: open })
  const close = (then: () => void) => {
    setOpen(false)
    then()
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={trigger}>{children}</PopoverTrigger>
      {/* Back to the button from the keyboard only: after a click it would wear a ring. */}
      <PopoverContent
        align="end"
        className="w-80 p-0"
        finalFocus={(closedBy) => closedBy === 'keyboard'}
      >
        <Command>
          <CommandInput placeholder="Chercher un canal…" />
          {channels.isError ? (
            <p role="alert" className="px-3 py-2 text-sm text-destructive">
              {errorMessage(channels.error)}
            </p>
          ) : null}
          <CommandList>
            <CommandEmpty>
              {channels.isError
                ? null
                : channels.isPending
                  ? 'Lecture des canaux…'
                  : 'Aucun canal. Un canal privé n’apparaît qu’une fois Solen invité dedans.'}
            </CommandEmpty>
            <CommandGroup>
              {channels.data?.channels.map((channel) => (
                <CommandItem
                  key={channel.id}
                  value={channel.name}
                  data-checked={channel.id === selected}
                  onSelect={() => close(() => onChoose({ id: channel.id, name: channel.name }))}
                >
                  # {channel.name}
                </CommandItem>
              ))}
              {onRemove ? (
                <CommandItem value="retirer le canal" onSelect={() => close(onRemove)}>
                  Ne plus relier de canal
                </CommandItem>
              ) : null}
            </CommandGroup>
          </CommandList>
        </Command>
        <p className="border-t px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">{note}</p>
      </PopoverContent>
    </Popover>
  )
}

/** The button of a project's channel and the list it opens. */
export function ChannelPicker({
  projectId,
  channel: current,
  trigger,
  children,
}: {
  projectId: string
  channel: ProjectSlack['channel']
  trigger: ReactElement
  children: ReactNode
}) {
  const link = useLinkChannel(projectId)

  return (
    <ChannelList
      projectId={projectId}
      selected={current?.id}
      trigger={trigger}
      onChoose={(channel) => link.mutate(channel)}
      onRemove={current ? () => link.mutate(null) : undefined}
      note="Les étapes du projet y sont annoncées, visibles de tout le canal. « Garder dans Solen » y propose ce projet."
    >
      {children}
    </ChannelList>
  )
}

/** The channel of a project: shown once Slack is connected, chosen by who manages it. */
export function SlackChannel({ projectId }: { projectId: string }) {
  const { data: slack } = useQuery(projectSlackQuery(projectId))

  if (!slack?.connected || (!slack.canChange && !slack.channel)) return null
  const label = slack.channel ? `# ${slack.channel.name}` : 'Relier un canal'
  if (!slack.canChange) {
    return (
      <span className="flex h-8 items-center gap-2 text-sm text-muted-foreground">
        <SlackIcon className="size-4" />
        {label}
      </span>
    )
  }

  return (
    <ChannelPicker
      projectId={projectId}
      channel={slack.channel}
      trigger={<Button variant="outline" aria-label={`Canal Slack : ${label}`} />}
    >
      <SlackIcon />
      <span className="max-w-40 truncate">{label}</span>
    </ChannelPicker>
  )
}
