import { suggestProjectCode } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@repo/ui/components/sheet'
import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { ProjectEssentials } from '#components/project-essentials'
import { api } from '#lib/api'
import { useProjectChange } from '#lib/project-change'
import {
  clientSuggestions,
  essentialsErrors,
  projectsQuery,
  type Essentials,
  type Project,
} from '#lib/projects'

const toEssentials = (project: Project): Essentials => ({
  name: project.name,
  code: project.code,
  client: project.client ?? '',
  startDate: project.startDate ?? '',
  endDate: project.endDate ?? '',
  objective: project.objective ?? '',
  icon: project.icon,
  cover: project.cover,
})

/**
 * "Modifier le projet": the details of the creation screen, in a side panel.
 * Saved at once on screen; rolled back with the reason if the API refuses.
 */
export function ProjectDetailsSheet({
  project,
  open,
  onOpenChange,
}: {
  project: Project
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
      >
        {/* Remounted at each opening: the form starts from the project as it is now. */}
        {open ? <DetailsForm project={project} onDone={() => onOpenChange(false)} /> : null}
      </SheetContent>
    </Sheet>
  )
}

function DetailsForm({ project, onDone }: { project: Project; onDone: () => void }) {
  const [value, setValue] = useState(() => toEssentials(project))
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})
  const { data: projects = [] } = useQuery(projectsQuery)
  const change = useProjectChange(project.id)

  const takenCodes = projects.filter((p) => p.id !== project.id).map((p) => p.code)
  const code = value.code || suggestProjectCode(value.name || 'Projet', takenCodes)
  const clients = clientSuggestions(projects)

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    const found = essentialsErrors(value, code, takenCodes)
    setErrors(found)
    if (Object.keys(found).length > 0) return

    const body = {
      name: value.name.trim(),
      code,
      client: value.client.trim() || null,
      objective: value.objective.trim() || null,
      startDate: value.startDate || null,
      endDate: value.endDate || null,
      icon: value.icon,
    }
    change.mutate({
      apply: (current) => ({ ...current, ...body }),
      request: () => api(`/projects/${project.id}`, { method: 'PATCH', body }),
    })
    onDone()
  }

  return (
    <form noValidate onSubmit={onSubmit} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <SheetHeader className="border-b">
        <SheetTitle>Modifier le projet</SheetTitle>
        <SheetDescription>Le nom, le client, les dates et l’icône.</SheetDescription>
      </SheetHeader>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <ProjectEssentials
          value={value}
          onChange={(next) => {
            setValue((current) => ({ ...current, ...next }))
            setErrors((current) => {
              const rest = { ...current }
              for (const key of Object.keys(next)) delete rest[key]
              return rest
            })
          }}
          code={code}
          clients={clients}
          errors={errors}
          preview={false}
        />
      </div>
      <SheetFooter className="flex-row justify-end border-t">
        <Button type="button" variant="outline" onClick={onDone}>
          Annuler
        </Button>
        <Button type="submit">Enregistrer</Button>
      </SheetFooter>
    </form>
  )
}
