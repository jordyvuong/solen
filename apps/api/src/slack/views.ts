import {
  AGENDA_ITEM_MAX,
  escapeSlack,
  SLACK_KEEP_KINDS,
  TASK_TITLE_MAX,
  truncate,
  type SlackKeepKind,
} from '@repo/core'
import type { SlackView } from './gateway'

export const KEEP_VIEW = 'solen_keep_view'

/** What the modal carries from the message it was opened on (Slack allows 3,000 characters). */
export interface KeepContext {
  channelId: string
  channelName: string
  domain: string
  ts: string
  threadTs: string
  authorName: string | null
  text: string
  responseUrl: string
}

export interface Choice {
  value: string
  label: string
}

export interface KeepForm {
  context: KeepContext
  kind: SlackKeepKind
  projects: Choice[]
  projectId: string
  /** For a proof: the criteria of the phases not done. */
  criteria: Choice[]
  /** For a task: the people of the project. */
  people: Choice[]
  /** For an agenda point: the meetings to come, the next one first. */
  meetings: Choice[]
  /** Where to plan one, when there is none. */
  meetingsUrl: string
}

const KIND_LABELS: Record<SlackKeepKind, string> = {
  decision: 'Décision',
  proof: 'Preuve d’étape',
  task: 'Tâche',
  agenda: 'Point à l’ordre du jour',
}

const plain = (text: string) => ({ type: 'plain_text', text })
/** Slack caps an option's label at 75 characters. */
const option = ({ value, label }: Choice) => ({ text: plain(truncate(label, 75)), value })
function input(blockId: string, label: string, element: object, extra: object = {}) {
  return { type: 'input', block_id: blockId, label: plain(label), element, ...extra }
}

function select(choices: Choice[], selected?: string) {
  const current = choices.find((c) => c.value === selected)
  return {
    type: 'static_select',
    action_id: 'value',
    options: choices.map(option),
    ...(current && { initial_option: option(current) }),
  }
}

/** The fields of one kind. Ids carry the project: changing it empties what depends on it. */
function fields(form: KeepForm): object[] {
  const { kind, projectId, context } = form
  if (kind === 'decision') {
    return [
      input('decision', 'Décision', {
        type: 'plain_text_input',
        action_id: 'value',
        multiline: true,
        max_length: 500,
        initial_value: truncate(context.text, 500),
      }),
    ]
  }
  if (kind === 'agenda') {
    const next = form.meetings[0]
    if (!next) {
      const text = `Aucune réunion à venir dans ce projet. <${form.meetingsUrl}|Planifiez-en une> dans Solen.`
      return [{ type: 'section', block_id: 'nothing', text: { type: 'mrkdwn', text } }]
    }
    return [
      input(`meeting:${projectId}`, 'Réunion', select(form.meetings, next.value)),
      input('point', 'Point', {
        type: 'plain_text_input',
        action_id: 'value',
        max_length: AGENDA_ITEM_MAX,
        initial_value: truncate(context.text.split('\n')[0] ?? '', AGENDA_ITEM_MAX),
      }),
    ]
  }
  if (kind === 'proof') {
    if (form.criteria.length === 0) {
      return [
        {
          type: 'section',
          block_id: 'nothing',
          text: plain('Ce projet n’a aucun critère d’étape à prouver.'),
        },
      ]
    }
    const tick = { text: plain('Cocher le critère'), value: 'check' }
    return [
      input(`criterion:${projectId}`, 'Critère', select(form.criteria)),
      input(
        'check',
        'Étape',
        { type: 'checkboxes', action_id: 'value', options: [tick], initial_options: [tick] },
        { optional: true },
      ),
    ]
  }
  return [
    input('title', 'Titre', {
      type: 'plain_text_input',
      action_id: 'value',
      max_length: TASK_TITLE_MAX,
      initial_value: truncate(context.text.split('\n')[0] ?? '', TASK_TITLE_MAX),
    }),
    ...(form.people.length > 0
      ? [input(`assignee:${projectId}`, 'Responsable', select(form.people), { optional: true })]
      : []),
    input('due', 'Échéance', { type: 'datepicker', action_id: 'value' }, { optional: true }),
  ]
}

export function keepView(form: KeepForm): SlackView {
  const { context } = form
  const kind = { text: plain(KIND_LABELS[form.kind]), value: form.kind }
  const quote = truncate(context.text, 300).replace(/\n/g, '\n>')
  return {
    type: 'modal',
    callback_id: KEEP_VIEW,
    private_metadata: JSON.stringify(context),
    title: plain('Garder dans Solen'),
    submit: plain('Garder'),
    close: plain('Annuler'),
    blocks: [
      input('project', 'Projet', select(form.projects, form.projectId), { dispatch_action: true }),
      input(
        'kind',
        'Garder comme',
        {
          type: 'radio_buttons',
          action_id: 'value',
          initial_option: kind,
          options: SLACK_KEEP_KINDS.map((k) => ({ text: plain(KIND_LABELS[k]), value: k })),
        },
        { dispatch_action: true },
      ),
      ...fields(form),
      {
        type: 'context',
        elements: [
          {
            type: 'mrkdwn',
            text: `${context.authorName ? `${escapeSlack(context.authorName)}\n` : ''}>${escapeSlack(quote)}`,
          },
        ],
      },
    ],
  }
}

/** A modal that only says why nothing can be kept. */
export function noticeView(message: string): SlackView {
  return {
    type: 'modal',
    title: plain('Garder dans Solen'),
    close: plain('Fermer'),
    blocks: [{ type: 'section', text: plain(message) }],
  }
}
