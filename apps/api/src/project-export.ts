import { ServerBlockNoteEditor } from '@blocknote/server-util'
import { getDocument } from '@blocknote/server-util/dom'
import {
  cleanFileName,
  DECISION_LABELS,
  freeName,
  GATE_STATUS_LABELS,
  PHASE_STATUS_LABELS,
  plainBlocks,
  projectDirName,
  PROJECT_ROLE_LABELS,
  PROJECT_STATUS_LABELS,
  storageKey,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  taskKey,
  toCsv,
  versionKey,
  type AttendeeStatus,
  type DocumentBlock,
  type FolderNode,
  type MeetingStatus,
} from '@repo/core'
import { schema, type Database } from '@repo/db'
import type { Storage } from '@repo/storage'
import { and, asc, eq, isNull } from 'drizzle-orm'
import type { PgColumn } from 'drizzle-orm/pg-core'
import type { LiveReader } from './http/spec-versions'
import { meetingNotesSchema } from './meeting-notes'

/**
 * Gathers what a project holds into the entries of its export (ADR 0013): Markdown,
 * CSV and the files as they are, readable without Solen. What is in the trash stays out.
 */

/** An entry of the archive: a text written here, or bytes read from the storage when their turn comes. */
export type ExportEntry =
  { path: string; text: string } | { path: string; key: string; modifiedAt: Date }

const MEETING_STATUS_LABELS: Record<MeetingStatus, string> = {
  planned: 'Prévue',
  live: 'En cours',
  done: 'Terminée',
}

const ATTENDEE_STATUS_LABELS: Record<AttendeeStatus, string> = {
  invited: 'Convié',
  present: 'Présent',
  excused: 'Excusé',
}

const FILES = 'Fichiers'
const OLD_VERSIONS = 'Anciennes versions des fichiers'
const SPEC = 'Cahier des charges'
const MINUTES = 'Comptes rendus'

export async function buildProjectExport({
  db,
  storage,
  project,
  timeZone,
  exportedBy,
  liveDocument,
  now = new Date(),
}: {
  db: Database
  storage: Storage
  project: typeof schema.project.$inferSelect
  timeZone: string
  exportedBy: string
  liveDocument?: LiveReader
  now?: Date
}): Promise<{ name: string; entries: ExportEntry[]; missing: string[] }> {
  /** The project's rows of a table: its organization's, and no other. */
  const of = (table: { organizationId: PgColumn; projectId: PgColumn }) =>
    and(eq(table.organizationId, project.organizationId), eq(table.projectId, project.id))

  const [
    users,
    members,
    phases,
    criteria,
    gates,
    validations,
    documents,
    references,
    versions,
    versionFiles,
    threads,
    comments,
    meetings,
    attendees,
    agenda,
    decisions,
    actions,
    tasks,
    checklist,
    dependencies,
    taskComments,
    folders,
    files,
    fileVersions,
  ] = await Promise.all([
    db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user),
    db
      .select({ userId: schema.projectMember.userId, role: schema.projectMember.role })
      .from(schema.projectMember)
      .where(of(schema.projectMember)),
    db
      .select()
      .from(schema.projectPhase)
      .where(of(schema.projectPhase))
      .orderBy(asc(schema.projectPhase.position)),
    db
      .select()
      .from(schema.phaseCriterion)
      .where(of(schema.phaseCriterion))
      .orderBy(asc(schema.phaseCriterion.position)),
    db.select().from(schema.gate).where(of(schema.gate)).orderBy(asc(schema.gate.createdAt)),
    db
      .select()
      .from(schema.validation)
      .where(of(schema.validation))
      .orderBy(asc(schema.validation.createdAt)),
    db
      .select({
        id: schema.document.id,
        kind: schema.document.kind,
        title: schema.document.title,
        content: schema.document.content,
      })
      .from(schema.document)
      .where(of(schema.document))
      .orderBy(asc(schema.document.createdAt)),
    db.select().from(schema.documentFile).where(of(schema.documentFile)),
    db
      .select()
      .from(schema.documentVersion)
      .where(of(schema.documentVersion))
      .orderBy(asc(schema.documentVersion.createdAt)),
    db.select().from(schema.documentVersionFile).where(of(schema.documentVersionFile)),
    db
      .select()
      .from(schema.documentThread)
      .where(of(schema.documentThread))
      .orderBy(asc(schema.documentThread.createdAt)),
    db
      .select()
      .from(schema.documentComment)
      .where(of(schema.documentComment))
      .orderBy(asc(schema.documentComment.createdAt)),
    db
      .select()
      .from(schema.meeting)
      .where(and(of(schema.meeting), isNull(schema.meeting.deletedAt)))
      .orderBy(asc(schema.meeting.startsAt)),
    db.select().from(schema.meetingAttendee).where(of(schema.meetingAttendee)),
    db
      .select()
      .from(schema.meetingAgendaItem)
      .where(of(schema.meetingAgendaItem))
      .orderBy(asc(schema.meetingAgendaItem.position)),
    db
      .select()
      .from(schema.meetingDecision)
      .where(of(schema.meetingDecision))
      .orderBy(asc(schema.meetingDecision.createdAt), asc(schema.meetingDecision.position)),
    db
      .select()
      .from(schema.meetingAction)
      .where(of(schema.meetingAction))
      .orderBy(asc(schema.meetingAction.position)),
    db
      .select()
      .from(schema.task)
      .where(and(of(schema.task), isNull(schema.task.deletedAt)))
      .orderBy(asc(schema.task.number)),
    db
      .select()
      .from(schema.taskChecklistItem)
      .where(of(schema.taskChecklistItem))
      .orderBy(asc(schema.taskChecklistItem.position)),
    db.select().from(schema.taskDependency).where(of(schema.taskDependency)),
    db
      .select()
      .from(schema.taskComment)
      .where(of(schema.taskComment))
      .orderBy(asc(schema.taskComment.createdAt)),
    db.select().from(schema.projectFolder).where(of(schema.projectFolder)),
    db
      .select()
      .from(schema.projectFile)
      .where(and(of(schema.projectFile), isNull(schema.projectFile.deletedAt)))
      .orderBy(asc(schema.projectFile.name)),
    db
      .select()
      .from(schema.fileVersion)
      .where(of(schema.fileVersion))
      .orderBy(asc(schema.fileVersion.number)),
  ])

  const names = new Map(users.map((user) => [user.id, user.name]))
  const nameOf = (userId: string | null) => (userId ? (names.get(userId) ?? '') : '')

  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('fr-FR', { timeZone, ...options })
  const longDay = format({ dateStyle: 'long' })
  const hour = format({ timeStyle: 'short' })
  const stamp = format({ dateStyle: 'short', timeStyle: 'short' })
  const at = (date: Date | null) => (date ? stamp.format(date) : '')
  /** A date without an hour (`2026-12-03`), as a spreadsheet reads it. */
  const day = (date: string | null) => (date ? date.split('-').reverse().join('/') : '')
  /** `2026-12-03`, in the reader's time zone: names that sort by date. */
  const isoDay = (date: Date) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date)

  const entries: ExportEntry[] = []
  const missing: string[] = []

  /** A path no other entry has: two meetings of one day and one title stay two files. */
  const taken = new Map<string, string[]>()
  function place(folder: readonly string[], name: string) {
    const directory = folder.join('/')
    const used = taken.get(directory) ?? []
    const free = freeName(cleanFileName(name) ?? 'Sans titre', used)
    taken.set(directory, [...used, free])
    return directory ? `${directory}/${free}` : free
  }
  const write = (folder: readonly string[], name: string, text: string) => {
    entries.push({ path: place(folder, name), text })
  }

  // Turning blocks into Markdown goes through a DOM.
  const editor = ServerBlockNoteEditor.create({ schema: meetingNotesSchema }, getDocument())
  const markdown = async (blocks: readonly DocumentBlock[]) =>
    (await editor.blocksToMarkdownLossy(plainBlocks(blocks) as never)).trim()
  /** The text as it is on screen: an open document is ahead of its last save. */
  const currentText = (document: (typeof documents)[number]) =>
    markdown(liveDocument?.(document.id) ?? document.content)

  // The files, where they are in the project's folders.
  const tree = new Map<string, FolderNode>(folders.map((folder) => [folder.id, folder]))
  /** The names of the folders down to this one; null if it or a parent is in the trash. */
  function folderPath(folderId: string | null): string[] | null {
    const path: string[] = []
    let current = folderId
    while (current) {
      const folder = tree.get(current)
      if (!folder || folder.deletedAt) return null
      path.unshift(folder.name)
      current = folder.parentId
    }
    return path
  }

  async function stored(folder: string[], name: string, key: string, modifiedAt: Date) {
    const path = place(folder, name)
    // Checked before anything is sent: a file removed by hand from the storage is
    // listed as missing instead of breaking the whole archive.
    if (await storage.stat(key)) entries.push({ path, key, modifiedAt })
    else missing.push(path)
  }

  /** Where each file is in the archive, to name it elsewhere. */
  const filePaths = new Map<string, string>()
  for (const file of files) {
    const path = folderPath(file.folderId)
    if (!path || !project.filesDir) continue
    const folder = [FILES, ...path]
    filePaths.set(file.id, [...folder, file.name].join('/'))
    await stored(folder, file.name, storageKey(project.filesDir, tree, file), file.updatedAt)
    for (const version of fileVersions) {
      if (version.fileId !== file.id || version.number >= file.version) continue
      const dot = version.name.lastIndexOf('.')
      const stem = dot > 0 ? version.name.slice(0, dot) : version.name
      const extension = dot > 0 ? version.name.slice(dot) : ''
      await stored(
        [OLD_VERSIONS, ...path],
        `${stem} (v${version.number})${extension}`,
        versionKey(project.filesDir, file.id, version.number, version.name),
        version.createdAt,
      )
    }
  }

  // The project itself: its details, team and phases.
  const overview = [
    `# ${project.name}`,
    '',
    `- Code : ${project.code}`,
    ...(project.client ? [`- Client : ${project.client}`] : []),
    `- Statut : ${PROJECT_STATUS_LABELS[project.status]}`,
    ...(project.startDate || project.endDate
      ? [`- Dates : ${day(project.startDate) || '?'} → ${day(project.endDate) || '?'}`]
      : []),
  ]
  if (project.objective) overview.push('', '## Objectif', '', project.objective)
  overview.push('', '## Équipe', '')
  for (const member of members) {
    overview.push(`- ${nameOf(member.userId)} : ${PROJECT_ROLE_LABELS[member.role]}`)
  }
  if (phases.length > 0) overview.push('', '## Phases')
  for (const [index, phase] of phases.entries()) {
    overview.push('', `### ${index + 1}. ${phase.name} (${PHASE_STATUS_LABELS[phase.status]})`, '')
    if (phase.ownerId) overview.push(`- Responsable : ${nameOf(phase.ownerId)}`)
    if (phase.startDate || phase.endDate) {
      overview.push(`- Dates : ${day(phase.startDate) || '?'} → ${day(phase.endDate) || '?'}`)
    }
    const own = criteria.filter((criterion) => criterion.phaseId === phase.id)
    if (own.length > 0) overview.push('', 'Critères de sortie :', '')
    for (const criterion of own) {
      const proof =
        criterion.evidenceUrl ??
        (criterion.evidenceFileId ? filePaths.get(criterion.evidenceFileId) : undefined)
      const notes = [
        ...(criterion.status === 'waived'
          ? [`levé par ${nameOf(criterion.resolvedBy)} : ${criterion.waivedReason ?? ''}`]
          : []),
        ...(proof ? [`preuve : ${proof}`] : []),
      ]
      const mark = criterion.status === 'checked' ? 'x' : ' '
      overview.push(`- [${mark}] ${[criterion.label, ...notes].join(', ')}`)
    }
  }
  write([], 'Projet.md', `${overview.join('\n')}\n`)

  // The cahier des charges: as it is, as it was validated, and what was said about it.
  const spec = documents.find((document) => document.kind === 'spec')
  if (spec) {
    const linked = references
      .filter((reference) => reference.documentId === spec.id)
      .flatMap((reference) => filePaths.get(reference.fileId) ?? [])
    const current = [`# ${SPEC}`, '', await currentText(spec)]
    if (linked.length > 0) {
      current.push('', '## Documents de référence', '', ...linked.map((path) => `- ${path}`))
    }
    write([SPEC], `${SPEC}.md`, `${current.join('\n')}\n`)

    for (const version of versions) {
      if (version.documentId !== spec.id || version.number === null) continue
      const joined = versionFiles.filter((file) => file.versionId === version.id)
      const text = [
        `# ${SPEC}, version ${version.number}`,
        '',
        ...(version.decidedAt ? [`Validée le ${longDay.format(version.decidedAt)}.`, ''] : []),
        await markdown(version.content),
      ]
      if (joined.length > 0) {
        text.push('', '## Documents de référence', '')
        text.push(...joined.map((file) => `- ${file.name} (version ${file.fileVersion})`))
      }
      write([SPEC], `Version ${version.number}.md`, `${text.join('\n')}\n`)
    }

    const said = threads.filter((thread) => thread.documentId === spec.id)
    if (said.length > 0) {
      const text = [`# Commentaires du ${SPEC.toLowerCase()}`]
      for (const thread of said) {
        const about = thread.quote ? `« ${thread.quote} »` : 'Sur tout le document'
        text.push('', `## ${about}${thread.resolvedAt ? ' (résolu)' : ''}`, '')
        for (const comment of comments.filter((comment) => comment.threadId === thread.id)) {
          const body = comment.body.replaceAll('\n', '\n  ')
          text.push(`- **${nameOf(comment.authorId)}**, ${at(comment.createdAt)} : ${body}`)
        }
      }
      write([SPEC], 'Commentaires.md', `${text.join('\n')}\n`)
    }
  }

  for (const document of documents) {
    if (document.kind !== 'note') continue
    const text = `# ${document.title}\n\n${await currentText(document)}\n`
    write(['Documents'], `${document.title}.md`, text)
  }

  const keys = new Map(tasks.map((task) => [task.id, taskKey(project.code, task.number)]))

  // One file per meeting.
  const meetingNames = new Map<string, string>()
  for (const meeting of meetings) {
    meetingNames.set(meeting.id, `${meeting.title} (${isoDay(meeting.startsAt)})`)
    const text = [
      `# ${meeting.title}`,
      '',
      `- Date : ${longDay.format(meeting.startsAt)}, ${hour.format(meeting.startsAt)} – ${hour.format(meeting.endsAt)}`,
      ...(meeting.location ? [`- Lieu : ${meeting.location}`] : []),
      `- Statut : ${MEETING_STATUS_LABELS[meeting.status]}`,
    ]
    const present = attendees.filter((attendee) => attendee.meetingId === meeting.id)
    if (present.length > 0) {
      text.push('', '## Participants', '')
      for (const attendee of present) {
        text.push(`- ${nameOf(attendee.userId)} : ${ATTENDEE_STATUS_LABELS[attendee.status]}`)
      }
    }
    const items = agenda.filter((item) => item.meetingId === meeting.id)
    if (items.length > 0) {
      text.push('', '## Ordre du jour', '')
      for (const item of items) {
        const presenter = item.presenterId ? ` (${nameOf(item.presenterId)})` : ''
        text.push(`- [${item.done ? 'x' : ' '}] ${item.title}${presenter}`)
      }
    }
    const notes = documents.find((document) => document.id === meeting.documentId)
    const written = notes ? await currentText(notes) : ''
    if (written) text.push('', '## Notes', '', written)
    const decided = decisions.filter((decision) => decision.meetingId === meeting.id)
    if (decided.length > 0) {
      text.push('', '## Décisions', '', ...decided.map((decision) => `- ${decision.body}`))
    }
    const todo = actions.filter((action) => action.meetingId === meeting.id)
    if (todo.length > 0) {
      text.push('', '## Actions', '')
      for (const action of todo) {
        // Once a task stands for it, the task says who, when and whether it is done.
        const task = tasks.find((task) => task.id === action.taskId)
        const done = task ? task.status === 'done' : action.done
        const notes = [
          nameOf(task ? task.assigneeId : action.assigneeId),
          day(task ? task.dueDate : action.dueDate),
          task ? (keys.get(task.id) ?? '') : '',
        ].filter(Boolean)
        const detail = notes.length > 0 ? ` (${notes.join(', ')})` : ''
        text.push(`- [${done ? 'x' : ' '}] ${task?.title ?? action.body}${detail}`)
      }
    }
    write([MINUTES], `${isoDay(meeting.startsAt)} ${meeting.title}.md`, `${text.join('\n')}\n`)
  }

  if (tasks.length > 0) {
    const phaseNames = new Map(phases.map((phase) => [phase.id, phase.name]))
    write(
      [],
      'Tâches.csv',
      toCsv(
        [
          'Référence',
          'Titre',
          'Statut',
          'Priorité',
          'Responsable',
          'Échéance',
          'Phase',
          'Étiquettes',
          'Description',
          'Sous-tâches',
          'Bloquée par',
          'Fichiers',
          'Créée par',
          'Créée le',
          'Terminée le',
        ],
        tasks.map((task) => [
          keys.get(task.id),
          task.title,
          TASK_STATUS_LABELS[task.status],
          TASK_PRIORITY_LABELS[task.priority],
          nameOf(task.assigneeId),
          day(task.dueDate),
          task.phaseId ? phaseNames.get(task.phaseId) : '',
          task.labels.join(', '),
          task.description,
          checklist
            .filter((item) => item.taskId === task.id)
            .map((item) => `[${item.done ? 'x' : ' '}] ${item.label}`)
            .join('\n'),
          dependencies
            .filter((dependency) => dependency.taskId === task.id)
            .flatMap((dependency) => keys.get(dependency.blockedById) ?? [])
            .join(', '),
          task.folderId ? folderPath(task.folderId)?.join('/') : '',
          nameOf(task.createdBy),
          at(task.createdAt),
          at(task.completedAt),
        ]),
      ),
    )
    const onTasks = taskComments.filter((comment) => keys.has(comment.taskId))
    if (onTasks.length > 0) {
      write(
        [],
        'Commentaires des tâches.csv',
        toCsv(
          ['Tâche', 'Auteur', 'Date', 'Commentaire'],
          onTasks.map((comment) => [
            keys.get(comment.taskId),
            nameOf(comment.authorId),
            at(comment.createdAt),
            comment.body,
          ]),
        ),
      )
    }
  }

  // Decisions of meetings still there, and those kept from Slack.
  const kept = decisions.filter(
    (decision) => !decision.meetingId || meetingNames.has(decision.meetingId),
  )
  if (kept.length > 0) {
    write(
      [],
      'Décisions.csv',
      toCsv(
        ['Date', 'Réunion', 'Décision', 'Auteur', 'Message Slack'],
        kept.map((decision) => [
          at(decision.createdAt),
          decision.meetingId ? meetingNames.get(decision.meetingId) : '',
          decision.body,
          nameOf(decision.authorId),
          decision.source?.permalink,
        ]),
      ),
    )
  }

  // Every validation asked, with each answer: of a gate, then of the cahier des charges.
  const requests = [
    ...gates.map((gate) => ({
      subjectType: 'gate',
      id: gate.id,
      subject:
        gate.kind === 'launch'
          ? 'Lancement'
          : gate.kind === 'acceptance'
            ? 'Recette'
            : `Phase « ${phases.find((phase) => phase.id === gate.phaseId)?.name ?? ''} »`,
      requestedBy: gate.requestedBy,
      createdAt: gate.createdAt,
      message: gate.message,
      status: gate.status,
    })),
    ...versions.map((version) => ({
      subjectType: 'document_version',
      id: version.id,
      subject: version.number === null ? SPEC : `${SPEC}, version ${version.number}`,
      requestedBy: version.requestedBy,
      createdAt: version.createdAt,
      message: version.message,
      status: version.status,
    })),
  ].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
  if (requests.length > 0) {
    write(
      [],
      'Validations.csv',
      toCsv(
        [
          'Objet',
          'Demandé par',
          'Demandé le',
          'Message',
          'Statut',
          'Valideur',
          'Décision',
          'Commentaire',
          'Réserves',
          'Décidé le',
        ],
        requests.flatMap((request) => {
          const asked = [
            request.subject,
            nameOf(request.requestedBy),
            at(request.createdAt),
            request.message,
            GATE_STATUS_LABELS[request.status],
          ]
          const answers = validations.filter(
            (answer) =>
              answer.subjectType === request.subjectType && answer.subjectId === request.id,
          )
          if (answers.length === 0) return [[...asked, '', '', '', '', '']]
          return answers.map((answer) => [
            ...asked,
            nameOf(answer.approverId),
            DECISION_LABELS[answer.decision],
            answer.comment,
            answer.reservations.join('\n'),
            at(answer.createdAt),
          ])
        }),
      ),
    )
  }

  const readme = [
    `# Export du projet ${project.name}`,
    '',
    `Fait le ${longDay.format(now)} à ${hour.format(now)} par ${exportedBy}.`,
    '',
    'Les documents sont en Markdown (un éditeur de texte les ouvre), les tableaux en CSV',
    '(un tableur les ouvre), les fichiers tels qu’ils ont été déposés.',
    'Ce qui est à la corbeille n’y est pas.',
  ]
  if (missing.length > 0) {
    readme.push('', '## Fichiers introuvables sur le stockage', '')
    readme.push(...missing.map((path) => `- ${path}`))
  }
  entries.unshift({ path: 'README.md', text: `${readme.join('\n')}\n` })

  return {
    name: `${projectDirName(project.code, project.name)} (export ${isoDay(now)}).zip`,
    entries,
    missing,
  }
}
