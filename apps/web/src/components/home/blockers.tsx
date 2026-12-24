import { Button } from '@repo/ui/components/button'
import { Card } from '@repo/ui/components/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@repo/ui/components/empty'
import { cn } from '@repo/ui/lib/utils'
import { Link } from '@tanstack/react-router'
import { CircleCheck } from 'lucide-react'
import { useState } from 'react'
import { Section } from '#components/page'
import { UserAvatar } from '#components/user-avatar'
import { useAssign, type TeamMember, type TeamTask } from '#lib/home'
import { dueLabel } from '#lib/tasks'

/** How many rows a group shows before "Voir les N autres". */
const CAPS = { late: 4, unassigned: 3 }

function detail(task: TeamTask, members: TeamMember[]) {
  const who = members.find((member) => member.userId === task.assigneeId)?.name
  const due = task.dueDate ? dueLabel(task.dueDate, task.status) : null
  const when = !due
    ? 'sans échéance'
    : due.late
      ? `en retard depuis ${due.text === 'Hier' ? 'hier' : `le ${due.text}`}`
      : `échéance : ${due.text.toLowerCase()}`
  // When first: a narrow screen cuts the end of the line.
  return [when.charAt(0).toUpperCase() + when.slice(1), who, task.projectName]
    .filter(Boolean)
    .join(' · ')
}

function Row({ task, members }: { task: TeamTask; members: TeamMember[] }) {
  const assign = useAssign()
  const team = members.filter((member) => member.projectId === task.projectId)
  return (
    <li className="flex items-center gap-3 pr-3 hover:bg-foreground/[0.025]">
      <Link
        to="/projets/$projectId/taches"
        params={{ projectId: task.projectId }}
        search={{ tache: task.key }}
        className="min-w-0 flex-1 py-2 pl-[18px]"
      >
        <span className="block truncate text-sm font-medium">{task.title}</span>
        <span className="num block truncate text-xs text-muted-foreground">
          {detail(task, members)}
        </span>
      </Link>
      {task.assigneeId === null ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="outline" size="sm" aria-label={`Assigner : ${task.title}`}>
                Assigner
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-52">
            {team.map((member) => (
              <DropdownMenuItem
                key={member.userId}
                onClick={() => assign.mutate({ task, assigneeId: member.userId })}
              >
                <UserAvatar name={member.name} image={member.image} size="sm" />
                {member.name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </li>
  )
}

/** What holds the team back: late tasks, and those nobody has. */
export function Blockers({
  blockers,
  members,
}: {
  blockers: { late: TeamTask[]; unassigned: TeamTask[] }
  members: TeamMember[]
}) {
  const [all, setAll] = useState(false)
  const groups = [
    { key: 'late', title: 'En retard', tasks: blockers.late },
    { key: 'unassigned', title: 'Sans responsable', tasks: blockers.unassigned },
  ] as const
  const count = blockers.late.length + blockers.unassigned.length
  const hidden = all
    ? 0
    : groups.reduce((sum, g) => sum + Math.max(0, g.tasks.length - CAPS[g.key]), 0)

  return (
    <div id="bloque" className="grid">
      <Section
        title="Ce qui bloque l’équipe"
        aside={
          count > 0 ? (
            <span className="num text-[13px] text-muted-foreground">
              {count} point{count > 1 ? 's' : ''}
            </span>
          ) : null
        }
      >
        {count === 0 ? (
          <Card className="flex-1 justify-center">
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <CircleCheck />
                </EmptyMedia>
                <EmptyTitle>Rien ne bloque</EmptyTitle>
                <EmptyDescription>
                  Aucune tâche en retard ni sans responsable dans vos projets.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </Card>
        ) : (
          <Card className="flex-1 gap-0 overflow-hidden py-1.5">
            {groups.map(({ key, title, tasks }) =>
              tasks.length === 0 ? null : (
                <div key={key}>
                  <h3
                    className={cn(
                      'px-[18px] pt-2 pb-1 text-[11px] font-semibold tracking-[0.06em] uppercase',
                      key === 'late' ? 'text-destructive-soft' : 'text-warning-soft',
                    )}
                  >
                    {title} <span className="num">· {tasks.length}</span>
                  </h3>
                  <ul aria-label={title}>
                    {(all ? tasks : tasks.slice(0, CAPS[key])).map((task) => (
                      <Row key={task.id} task={task} members={members} />
                    ))}
                  </ul>
                </div>
              ),
            )}
            {hidden > 0 ? (
              <Button
                variant="ghost"
                size="sm"
                className="mx-2 self-start"
                onClick={() => setAll(true)}
              >
                {hidden === 1 ? 'Voir l’autre' : `Voir les ${hidden} autres`}
              </Button>
            ) : null}
          </Card>
        )}
      </Section>
    </div>
  )
}
