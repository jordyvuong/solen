import { localDay, teamLoad } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import { Card } from '@repo/ui/components/card'
import { cn } from '@repo/ui/lib/utils'
import { useState } from 'react'
import { Section } from '#components/page'
import { UserAvatar } from '#components/user-avatar'
import type { TeamMember, TeamTask } from '#lib/home'

const CAP = 5
const PARTS = [
  { key: 'late', label: 'En retard', className: 'bg-destructive' },
  { key: 'due', label: 'À faire', className: 'bg-info' },
  { key: 'done', label: 'Faites', className: 'bg-success' },
] as const

/** Each person's week on the projects the user manages: counts, no judgement. */
export function TeamLoad({
  tasks,
  members,
  today,
}: {
  tasks: TeamTask[]
  members: TeamMember[]
  today: string
}) {
  const [all, setAll] = useState(false)
  const people = new Map(members.map((member) => [member.userId, member]))
  const assigned = new Set(tasks.map((task) => task.assigneeId))
  // Who works on the projects, and anyone else holding one of their tasks.
  const ids = [...people.keys()].filter(
    (id) =>
      assigned.has(id) ||
      members.some(
        (m) => m.userId === id && (m.role === 'contributor' || m.role === 'project_manager'),
      ),
  )
  const load = teamLoad(
    ids,
    tasks.map((task) => ({
      assigneeId: task.assigneeId,
      dueDate: task.dueDate,
      doneOn: task.completedAt ? localDay(new Date(task.completedAt)) : null,
    })),
    today,
  )
  const max = Math.max(...load.map((p) => p.late + p.due + p.done), 4)
  const shown = all ? load : load.slice(0, CAP)

  return (
    <Section title="L’équipe cette semaine">
      <Card className="flex-1 gap-0 py-1.5">
        <ul aria-label="Charge de l’équipe">
          {shown.map((person) => {
            const member = people.get(person.id)!
            const total = person.late + person.due + person.done
            return (
              <li key={person.id} className="flex min-h-12 items-center gap-3 px-[18px]">
                <UserAvatar name={member.name} image={member.image} size="sm" />
                <span className="w-28 flex-none truncate text-[13px]">{member.name}</span>
                <span aria-hidden className="flex h-2 min-w-0 flex-1 gap-0.5">
                  <span className="flex w-full gap-0.5 overflow-hidden rounded-full bg-foreground/[0.06]">
                    {PARTS.map((part) =>
                      person[part.key] > 0 ? (
                        <span
                          key={part.key}
                          className={part.className}
                          style={{ width: `${(person[part.key] / max) * 100}%` }}
                        />
                      ) : null,
                    )}
                  </span>
                </span>
                <span className="num w-16 flex-none text-right text-xs text-muted-foreground">
                  {total} tâche{total > 1 ? 's' : ''}
                </span>
                <span className="sr-only">
                  {person.late} en retard, {person.due} à faire, {person.done} faites
                </span>
              </li>
            )
          })}
        </ul>
        <div className="flex gap-4 px-[18px] py-2 text-xs text-muted-foreground">
          {PARTS.map((part) => (
            <span key={part.key} className="flex items-center gap-1.5">
              <span aria-hidden className={cn('size-2 rounded-full', part.className)} />
              {part.label}
            </span>
          ))}
        </div>
        {load.length > shown.length ? (
          <Button
            variant="ghost"
            size="sm"
            className="mx-2 self-start"
            onClick={() => setAll(true)}
          >
            {load.length - shown.length === 1
              ? 'Voir l’autre personne'
              : `Voir les ${load.length - shown.length} autres`}
          </Button>
        ) : null}
      </Card>
    </Section>
  )
}
