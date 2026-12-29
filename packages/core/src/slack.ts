/**
 * Pure rules of the Slack connector (docs/adr/0010-connecteur-slack.md): the manifest an
 * admin pastes into Slack, the text of a message as Solen keeps it, and its address.
 */

import type { GateStatus } from './gates'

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
export const SLACK_KEEP_KINDS = ['decision', 'proof', 'task', 'agenda'] as const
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
            description: 'Décision, preuve d’étape, tâche ou point de réunion',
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

/** `<`, `>` and `&` are Slack markup. */
export function escapeSlack(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** A message Solen posts: `text` is what notifications show. */
export interface SlackMessage {
  text: string
  blocks: Record<string, unknown>[]
}

/**
 * A validation request as the project channel reads it (ADR 0010, point 5). Neither the
 * request's message, a refusal's comment nor reservations: the detail is read in Solen.
 */
export interface SlackGateNotice {
  status: GateStatus
  /** "le lancement", "la phase Production", "la recette". */
  subject: string
  projectName: string
  requesterName: string | null
  /** Who is expected to decide, when designated; none: `fallback` says who. */
  approvers: { name: string; answered: boolean }[]
  fallback: string
  /** Who decided, once decided. */
  deciderNames: string[]
  /** For a phase. */
  criteria: { total: number; checked: number; waived: number } | null
  url: string
}

const GATE_TITLES: Record<GateStatus, string> = {
  pending: 'Validation demandée',
  approved: 'Approuvée',
  approved_with_reservations: 'Approuvée avec réserves',
  rejected: 'Refusée',
  cancelled: 'Demande retirée',
}

const section = (text: string) => ({ type: 'section', text: { type: 'mrkdwn', text } })

function openButton(url: string) {
  return {
    type: 'actions',
    elements: [
      {
        type: 'button',
        action_id: 'solen_open',
        text: { type: 'plain_text', text: 'Ouvrir dans Solen' },
        url,
      },
    ],
  }
}

function criteriaLine({ total, checked, waived }: NonNullable<SlackGateNotice['criteria']>) {
  const resolved = `Critères : ${checked} sur ${total} coché${checked > 1 ? 's' : ''}`
  return waived > 0 ? `${resolved}, ${waived} levé${waived > 1 ? 's' : ''}` : resolved
}

export function slackGateMessage(notice: SlackGateNotice): SlackMessage {
  const title = `${GATE_TITLES[notice.status]} : ${notice.subject}`
  const lines = [`*${escapeSlack(title)}*`, escapeSlack(notice.projectName)]
  if (notice.requesterName) lines.push(`Demandée par ${escapeSlack(notice.requesterName)}`)
  if (notice.status === 'pending') {
    const names = notice.approvers.map(
      (a) => `${escapeSlack(a.name)}${a.answered ? ' (a répondu)' : ''}`,
    )
    lines.push(`Attendue de ${names.length > 0 ? names.join(', ') : notice.fallback}`)
  } else if (notice.status !== 'cancelled' && notice.deciderNames.length > 0) {
    lines.push(`Par ${notice.deciderNames.map(escapeSlack).join(', ')}`)
  }
  if (notice.criteria && notice.status !== 'cancelled') lines.push(criteriaLine(notice.criteria))
  return {
    text: `${title} (${notice.projectName})`,
    blocks: [section(lines.join('\n')), openButton(notice.url)],
  }
}

/** A step of the project told in one line: a phase started, the project closed. */
export function slackStepMessage(title: string, projectName: string, url: string): SlackMessage {
  const line = `*${escapeSlack(title)}* · ${escapeSlack(projectName)}`
  return {
    text: `${title} (${projectName})`,
    blocks: [section(`${line}  <${url}|Ouvrir>`)],
  }
}

/**
 * The minutes of a meeting as the project channel reads them (ADR 0010, point 14): what
 * was decided and what is left to do, never the notes.
 */
export interface SlackMinutes {
  meetingTitle: string
  projectName: string
  /** ISO instant, told in the zone of the person who sends. */
  startsAt: string
  timeZone: string
  decisions: string[]
  actions: { body: string; assigneeName: string | null; dueDate: string | null }[]
  url: string
}

const MINUTES_LINES = 10
const MINUTES_LINE_MAX = 200
/** Slack refuses a section over 3,000 characters: room is kept for the last line. */
const SECTION_MAX = 2900

/** A titled list that stays readable: the first lines, then how many are left. */
function minutesList(title: string, lines: string[]) {
  let text = `*${title}*`
  let shown = 0
  for (const line of lines.slice(0, MINUTES_LINES)) {
    const next = `${text}\n• ${line}`
    if (next.length > SECTION_MAX) break
    text = next
    shown += 1
  }
  const left = lines.length - shown
  if (left > 0) text += `\n_et ${left} autre${left > 1 ? 's' : ''} dans Solen_`
  return section(text)
}

export function slackMinutesMessage(minutes: SlackMinutes): SlackMessage {
  const { decisions, actions } = minutes
  const title = `Compte rendu : ${minutes.meetingTitle}`
  const day = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: minutes.timeZone,
  }).format(new Date(minutes.startsAt))
  const due = (date: string) =>
    new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
      new Date(`${date}T00:00:00Z`),
    )
  const line = (text: string) => escapeSlack(truncate(text, MINUTES_LINE_MAX))
  const blocks: Record<string, unknown>[] = [
    section(`*${escapeSlack(title)}*\n${escapeSlack(minutes.projectName)} · ${day}`),
  ]
  if (decisions.length > 0) blocks.push(minutesList('Décisions', decisions.map(line)))
  if (actions.length > 0) {
    blocks.push(
      minutesList(
        'Actions à faire',
        actions.map((action) => {
          const owner = action.assigneeName ? escapeSlack(action.assigneeName) : 'sans responsable'
          const when = action.dueDate ? `, ${due(action.dueDate)}` : ''
          return `${line(action.body)} · ${owner}${when}`
        }),
      ),
    )
  }
  if (blocks.length === 1) blocks.push(section('Aucune décision ni action à faire.'))
  blocks.push(openButton(minutes.url))
  return { text: `${title} (${minutes.projectName})`, blocks }
}
