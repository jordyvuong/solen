/**
 * Pure rules of the Slack connector (docs/adr/0010-connecteur-slack.md): the manifest an
 * admin pastes into Slack, the text of a message as Solen keeps it, and its address.
 */

export const SLACK_SHORTCUT = 'solen_keep'

/** What the app asks of the workspace. */
export const SLACK_BOT_SCOPES = [
  'chat:write',
  'chat:write.public',
  'channels:read',
  'groups:read',
  'users:read',
  'users:read.email',
  'commands',
] as const

/** What a Slack message can become. */
export const SLACK_KEEP_KINDS = ['decision', 'proof', 'task'] as const
export type SlackKeepKind = (typeof SLACK_KEEP_KINDS)[number]

/** The manifest of the organization's own Slack app ("From a manifest"). */
export function slackManifest(): string {
  return JSON.stringify(
    {
      display_information: { name: 'Solen', description: 'Garder ce qui compte dans le projet' },
      features: {
        bot_user: { display_name: 'Solen', always_online: false },
        shortcuts: [
          {
            type: 'message',
            name: 'Garder dans Solen',
            callback_id: SLACK_SHORTCUT,
            description: 'Décision, preuve d’étape ou tâche',
          },
        ],
      },
      oauth_config: { scopes: { bot: [...SLACK_BOT_SCOPES] } },
      settings: {
        interactivity: { is_enabled: true },
        socket_mode_enabled: true,
        org_deploy_enabled: false,
        token_rotation_enabled: false,
      },
    },
    null,
    2,
  )
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>' }

/**
 * Slack's markup as plain text: `<https://x|the link>` reads "the link", `<@U1>` the
 * person's name when known, `<#C1|general>` "#general".
 */
export function slackText(raw: string, names: ReadonlyMap<string, string> = new Map()): string {
  return raw
    .replace(/<([^<>]*)>/g, (_match, inner: string) => {
      const bar = inner.indexOf('|')
      const target = bar === -1 ? inner : inner.slice(0, bar)
      const label = bar === -1 ? '' : inner.slice(bar + 1)
      if (target.startsWith('@')) return `@${names.get(target.slice(1)) ?? (label || 'quelqu’un')}`
      if (target.startsWith('#')) return `#${label || 'canal'}`
      if (target.startsWith('!')) return label || `@${target.slice(1)}`
      return label || target.replace(/^mailto:/, '')
    })
    .replace(/&(amp|lt|gt);/g, (entity) => ENTITIES[entity] ?? entity)
    .trim()
}

/** The ids of the people a message names, to look their names up. */
export function slackMentions(raw: string): string[] {
  return [...new Set([...raw.matchAll(/<@([A-Z0-9]+)(?:\|[^<>]*)?>/g)].map((m) => m[1]!))]
}

/** At most `max` characters, cut with an ellipsis. */
export function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`
}

/** The first line of a message: the title proposed for a task. */
export function firstLine(text: string, max: number): string {
  return truncate(text.split('\n')[0]?.trim() ?? '', max)
}

/**
 * The address of a message, built from what Slack sends: asking for it would fail in a
 * private channel the app is not in.
 */
export function slackPermalink(input: {
  domain: string
  channelId: string
  ts: string
  threadTs?: string
}): string {
  const base = `https://${input.domain}.slack.com/archives/${input.channelId}/p${input.ts.replace('.', '')}`
  return input.threadTs && input.threadTs !== input.ts
    ? `${base}?thread_ts=${input.threadTs}&cid=${input.channelId}`
    : base
}
