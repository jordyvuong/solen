import {
  PROJECT_CODE_MAX,
  PROJECT_ICONS,
  PROJECT_NAME_MAX,
  type ProjectIcon as Icon,
} from '@repo/core'
import { DateField } from '@repo/ui/components/date-field'
import { Field, FieldDescription, FieldLabel } from '@repo/ui/components/field'
import { SuggestField } from '@repo/ui/components/suggest-field'
import { TextField } from '@repo/ui/components/text-field'
import { Textarea } from '@repo/ui/components/textarea'
import { cn } from '@repo/ui/lib/utils'
import { ArrowRight } from 'lucide-react'
import { useId } from 'react'
import { ProjectIcon } from '#components/project-icon'
import { daysBetween, formatRange, PROJECT_ICON_LABELS, projectCover } from '#lib/projects'

export interface Essentials {
  name: string
  /** As typed; empty while it follows the name (see `suggestedCode`). */
  code: string
  client: string
  startDate: string
  endDate: string
  objective: string
  icon: Icon
  cover: number
}

const OBJECTIVE_MAX = 2000

/**
 * "1. L'essentiel" (Création mockup): name, client, code, dates, goal and icon,
 * with a preview of the project as the menu and its page will show it.
 */
export function ProjectEssentials({
  value,
  onChange,
  code,
  clients,
  errors,
}: {
  value: Essentials
  onChange: (change: Partial<Essentials>) => void
  /** The code that will be used: typed, or proposed from the name. */
  code: string
  /** Clients of the organization's projects, offered as you type. */
  clients: string[]
  errors: Record<string, string | undefined>
}) {
  const objectiveId = useId()
  const weeks =
    value.startDate && value.endDate && value.startDate <= value.endDate
      ? Math.ceil((daysBetween(value.startDate, value.endDate) + 1) / 7)
      : null

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex flex-col gap-[22px]">
        <TextField
          label="Nom du projet"
          name="name"
          autoFocus
          maxLength={PROJECT_NAME_MAX}
          placeholder="Visite immersive Vincennes"
          inputClassName="h-12 text-lg font-medium md:text-lg"
          value={value.name}
          onChange={(event) => onChange({ name: event.target.value })}
          error={errors.name}
        />

        <div className="grid gap-[22px] sm:grid-cols-2 sm:gap-3.5">
          <SuggestField
            label="Client"
            value={value.client}
            onChange={(client) => onChange({ client })}
            suggestions={clients}
            maxLength={PROJECT_NAME_MAX}
            hint="Choisissez un client existant, tapez un nouveau nom, ou « Interne »."
          />
          <TextField
            label="Code court"
            aside={<span className="text-[13px] text-muted-foreground">pour les tâches</span>}
            name="code"
            maxLength={PROJECT_CODE_MAX}
            autoComplete="off"
            spellCheck={false}
            inputClassName="num tracking-[0.06em] uppercase"
            placeholder={code}
            value={value.code}
            onChange={(event) =>
              onChange({ code: event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })
            }
            error={errors.code}
            hint={`Les tâches s’appelleront ${code}-1, ${code}-2…`}
          />
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">Dates</legend>
          <div className="flex items-start gap-2.5">
            <DateField
              label="Début"
              hideLabel
              placeholder="Début"
              value={value.startDate}
              onChange={(startDate) => onChange({ startDate })}
              className="flex-1"
            />
            <ArrowRight aria-hidden className="mt-2.5 size-4 flex-none text-muted-foreground" />
            <DateField
              label="Fin"
              hideLabel
              placeholder="Fin"
              value={value.endDate}
              min={value.startDate || undefined}
              onChange={(endDate) => onChange({ endDate })}
              error={errors.endDate}
              className="flex-1"
            />
          </div>
          <p className="num text-xs text-muted-foreground">
            {weeks
              ? `${weeks} semaine${weeks > 1 ? 's' : ''}. Vous pourrez ajuster chaque phase à l’étape suivante.`
              : 'Les phases s’enchaînent à partir du début. Sans fin, le projet finit avec sa dernière phase.'}
          </p>
        </fieldset>

        <Field>
          <FieldLabel htmlFor={objectiveId}>
            Objectif <span className="font-normal text-muted-foreground">· facultatif</span>
          </FieldLabel>
          <Textarea
            id={objectiveId}
            rows={3}
            maxLength={OBJECTIVE_MAX}
            value={value.objective}
            onChange={(event) => onChange({ objective: event.target.value })}
            aria-describedby={`${objectiveId}-hint`}
          />
          <FieldDescription id={`${objectiveId}-hint`}>
            Une phrase suffit. Elle ouvrira le cahier des charges.
          </FieldDescription>
        </Field>

        <fieldset>
          <legend className="mb-2 text-sm font-medium">Icône</legend>
          <div className="flex flex-wrap gap-2">
            {PROJECT_ICONS.map((icon) => (
              <label
                key={icon}
                className={cn(
                  'flex size-10 cursor-pointer items-center justify-center rounded-[10px] border bg-card text-foreground-2 transition-colors duration-(--duration-fast) hover:bg-secondary has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50',
                  value.icon === icon && 'border-info bg-info/10 text-foreground hover:bg-info/10',
                )}
              >
                <input
                  type="radio"
                  name="icon"
                  value={icon}
                  checked={value.icon === icon}
                  onChange={() => onChange({ icon })}
                  className="sr-only"
                />
                <ProjectIcon icon={icon} className="size-[18px]" />
                <span className="sr-only">{PROJECT_ICON_LABELS[icon]}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <Preview value={value} />
    </div>
  )
}

function Preview({ value }: { value: Essentials }) {
  const name = value.name.trim() || 'Nouveau projet'
  const meta = [
    value.client.trim(),
    formatRange(value.startDate || null, value.endDate || null, '→'),
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <aside aria-label="Aperçu" className="flex flex-col gap-2.5 lg:sticky lg:top-0">
      <div className="px-0.5 text-[11px] font-semibold tracking-[0.06em] text-subtle uppercase">
        Aperçu
      </div>
      <div className="overflow-hidden rounded-[14px] border bg-card">
        <div aria-hidden className="h-[84px]" style={{ background: projectCover(value.cover) }} />
        <div className="px-4 pb-4">
          <div className="relative -mt-[26px] flex size-[52px] items-center justify-center rounded-[14px] border border-input bg-card ring-[3px] ring-card">
            <ProjectIcon icon={value.icon} className="size-6" />
          </div>
          <div className="mt-2.5 truncate text-base font-semibold">{name}</div>
          {meta ? (
            <div className="num mt-0.5 truncate text-xs text-muted-foreground">{meta}</div>
          ) : null}
        </div>
      </div>
      <div className="rounded-[14px] border bg-card p-2">
        <div className="flex h-[34px] items-center gap-3 px-2.5 text-sm">
          <ProjectIcon icon={value.icon} className="size-[18px] flex-none" />
          <span className="truncate">{name}</span>
        </div>
      </div>
      <p className="px-0.5 text-xs text-muted-foreground">
        Ainsi dans le menu et sur la page du projet.
      </p>
    </aside>
  )
}
