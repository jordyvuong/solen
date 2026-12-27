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
import { useState } from 'react'
import { toast } from 'sonner'
import { SlackIcon } from '#components/icons'
import { api } from '#lib/api'
import { errorMessage } from '#lib/messages'
import { projectSlackQuery, slackChannelsQuery, SLACK_KEY, type ProjectSlack } from '#lib/slack'

/** The channel of a project: shown once Slack is connected, chosen by who manages it. */
export function SlackChannel({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const { data: slack } = useQuery(projectSlackQuery(projectId))
  const channels = useQuery({ ...slackChannelsQuery(projectId), enabled: open })

  // Optimistic: the button names the channel at once, and goes back on a refusal.
  const link = useMutation({
    mutationFn: (channel: ProjectSlack['channel']) =>
      api<ProjectSlack>(`/projects/${projectId}/slack`, {
        method: 'PUT',
        body: { channelId: channel?.id ?? null },
      }),
    onMutate: async (channel) => {
      const { queryKey } = projectSlackQuery(projectId)
      await queryClient.cancelQueries({ queryKey })
      const previous = queryClient.getQueryData(queryKey)
      if (previous) queryClient.setQueryData(queryKey, { ...previous, channel })
      return { previous }
    },
    onError: (error, _channel, context) => {
      if (context?.previous) {
        queryClient.setQueryData(projectSlackQuery(projectId).queryKey, context.previous)
      }
      toast.error(errorMessage(error))
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: SLACK_KEY }),
  })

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
  const choose = (channel: ProjectSlack['channel']) => {
    setOpen(false)
    link.mutate(channel)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="outline" aria-label={`Canal Slack : ${label}`} />}>
        <SlackIcon />
        <span className="max-w-40 truncate">{label}</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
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
                  data-checked={channel.id === slack.channel?.id}
                  onSelect={() => choose({ id: channel.id, name: channel.name })}
                >
                  # {channel.name}
                </CommandItem>
              ))}
              {slack.channel ? (
                <CommandItem value="retirer le canal" onSelect={() => choose(null)}>
                  Ne plus relier de canal
                </CommandItem>
              ) : null}
            </CommandGroup>
          </CommandList>
        </Command>
        <p className="border-t px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
          Les étapes du projet y sont annoncées, visibles de tout le canal. « Garder dans Solen » y
          propose ce projet.
        </p>
      </PopoverContent>
    </Popover>
  )
}
