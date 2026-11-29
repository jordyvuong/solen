import { Button } from '@repo/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@repo/ui/components/select'
import { cn } from '@repo/ui/lib/utils'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Copy, FilePlus2, LayoutTemplate, Upload } from 'lucide-react'
import { useState, type ComponentType, type FormEvent, type ReactNode } from 'react'
import { SoonTag } from '#components/app-shell/soon'
import { OpenNewProject } from '#lib/new-project'
import { TEMPLATES } from '#lib/project-templates'
import { projectsQuery } from '#lib/projects'

export function NewProjectProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <OpenNewProject.Provider value={() => setOpen(true)}>
      {children}
      <NewProjectDialog open={open} onOpenChange={setOpen} />
    </OpenNewProject.Provider>
  )
}

type Start = 'template' | 'copy' | 'import' | 'blank'

interface Choice {
  value: Start
  title: string
  description: string
  note?: string
  icon: ComponentType<{ className?: string }>
  tile: string
  soon?: boolean
}

/** "Nouveau projet — point de départ" (CreationDepart mockup): how the project starts. */
function NewProjectDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const navigate = useNavigate()
  const { data: projects = [] } = useQuery({ ...projectsQuery, enabled: open })
  const [start, setStart] = useState<Start>('template')
  const [source, setSource] = useState<string | null>(null)
  const sourceId = source ?? projects[0]?.id ?? null

  const choices: Choice[] = [
    {
      value: 'template',
      title: 'Partir d’un modèle',
      description: 'Des phases déjà prêtes, à ajuster.',
      note: `${TEMPLATES.filter((t) => t.phases.length > 0).length} modèles`,
      icon: LayoutTemplate,
      tile: 'bg-info/14 text-info',
    },
    {
      value: 'copy',
      title: 'Dupliquer un projet',
      description: 'Reprend les phases, leurs durées et l’équipe.',
      note: projects.length === 0 ? 'Aucun projet pour l’instant' : undefined,
      icon: Copy,
      tile: 'bg-violet-500/14 text-violet-300',
    },
    {
      value: 'import',
      title: 'Importer',
      description: 'Depuis Notion, Trello, Asana ou un CSV.',
      icon: Upload,
      tile: 'bg-success/14 text-success',
      soon: true,
    },
    {
      value: 'blank',
      title: 'Page vierge',
      description: 'Vous créez vos phases vous-même.',
      icon: FilePlus2,
      tile: 'bg-secondary text-muted-foreground',
    },
  ]

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (start === 'copy' && !sourceId) return
    onOpenChange(false)
    void navigate({
      to: '/projets/nouveau',
      search:
        start === 'copy'
          ? { depart: 'copie', source: sourceId ?? undefined }
          : start === 'blank'
            ? { depart: 'vierge' }
            : {},
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Centered by margins, not translate: no half-pixel blur (as in providers-setup). */}
      <DialogContent className="inset-0 m-auto h-fit max-h-[calc(100dvh-2rem)] translate-x-0 translate-y-0 grid-cols-1 overflow-y-auto sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle className="text-lg">Nouveau projet</DialogTitle>
          <DialogDescription>Comment voulez-vous démarrer ?</DialogDescription>
        </DialogHeader>
        <form id="new-project-start" onSubmit={onSubmit} className="grid gap-3">
          <fieldset className="grid gap-2.5 sm:grid-cols-2">
            <legend className="sr-only">Point de départ</legend>
            {choices.map((choice) => {
              const disabled = choice.soon || (choice.value === 'copy' && projects.length === 0)
              const Icon = choice.icon
              return (
                <label
                  key={choice.value}
                  className={cn(
                    'flex items-start gap-3.5 rounded-[14px] border bg-card p-4 transition-colors duration-(--duration-fast) has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50',
                    disabled ? 'cursor-default opacity-60' : 'cursor-pointer hover:bg-secondary',
                    start === choice.value && 'border-info bg-info/8 hover:bg-info/8',
                  )}
                >
                  <input
                    type="radio"
                    name="start"
                    value={choice.value}
                    checked={start === choice.value}
                    disabled={disabled}
                    onChange={() => setStart(choice.value)}
                    className="sr-only"
                  />
                  <span
                    className={cn(
                      'flex size-[38px] flex-none items-center justify-center rounded-[10px]',
                      choice.tile,
                    )}
                  >
                    <Icon className="size-[18px]" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-sm font-semibold">
                      {choice.title}
                      {choice.soon ? <SoonTag className="ml-0" /> : null}
                    </span>
                    <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">
                      {choice.description}
                    </span>
                    {choice.note ? (
                      <span className="mt-2 block text-xs text-subtle">{choice.note}</span>
                    ) : null}
                  </span>
                </label>
              )
            })}
          </fieldset>
          {start === 'copy' && projects.length > 0 ? (
            <Select
              items={projects.map((p) => ({ value: p.id, label: p.name }))}
              value={sourceId}
              onValueChange={setSource}
            >
              <SelectTrigger aria-label="Projet à dupliquer" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {projects.map((project) => (
                  <SelectItem key={project.id} value={project.id}>
                    {project.name}
                    {project.client ? (
                      <span className="text-muted-foreground">{project.client}</span>
                    ) : null}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </form>
        <DialogFooter>
          <Button type="submit" form="new-project-start">
            Continuer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
