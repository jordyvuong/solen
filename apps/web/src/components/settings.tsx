import { cn } from '@repo/ui/lib/utils'
import { Link, type LinkProps } from '@tanstack/react-router'
import { useId, type ReactNode } from 'react'
import { SoonTag, type IconComponent } from '#components/app-shell/soon'
import {
  ApprovalIcon,
  BackupIcon,
  DocumentIcon,
  LayoutIcon,
  PeopleIcon,
  PersonIcon,
  PlugIcon,
  ShieldIcon,
  StorageIcon,
  TemplatesIcon,
  UpdateIcon,
} from '#components/icons'
import type { Me } from '#lib/session'
import { Expand, Fade } from './expand'

type Entry =
  | { label: string; icon: IconComponent; to: LinkProps['to'] }
  | { label: string; icon: IconComponent; soon: true }

interface Group {
  label: string
  entries: Entry[]
}

function groupsFor(me: Me): Group[] {
  const groups: Group[] = [
    {
      label: 'Mon compte',
      entries: [
        { label: 'Profil', icon: PersonIcon, to: '/compte' },
        { label: 'Connexion et sécurité', icon: ShieldIcon, to: '/compte/securite' },
      ],
    },
  ]
  if (me.role === 'admin') {
    groups.push(
      {
        label: 'Organisation',
        entries: [
          { label: 'Général', icon: LayoutIcon, soon: true },
          { label: 'Membres', icon: PeopleIcon, to: '/parametres/membres' },
          { label: 'Sécurité', icon: ShieldIcon, to: '/parametres' },
          { label: 'Validations', icon: ApprovalIcon, to: '/parametres/validations' },
          { label: 'Modèles de projet', icon: TemplatesIcon, soon: true },
        ],
      },
      {
        label: 'Serveur',
        entries: [
          { label: 'Connecteurs', icon: PlugIcon, to: '/parametres/connecteurs' },
          { label: 'Stockage', icon: StorageIcon, to: '/parametres/stockage' },
          { label: 'Mises à jour', icon: UpdateIcon, to: '/parametres/mises-a-jour' },
          { label: 'Sauvegardes', icon: BackupIcon, to: '/parametres/sauvegardes' },
          { label: 'Journal d’audit', icon: DocumentIcon, soon: true },
        ],
      },
    )
  }
  return groups
}

const itemClass =
  'flex h-[34px] items-center gap-2.5 rounded-lg px-2.5 text-sm [&_svg]:size-4 [&_svg]:shrink-0'

/**
 * Settings pages: a 220 px menu grouped by
 * scope, the page beside it, the whole centered and at most 1,120 px wide (so a row
 * description fits beside its buttons).
 */
export function SettingsLayout({ me, children }: { me: Me; children: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-[1120px] flex-col gap-8 px-4 pt-6 pb-12 sm:px-10 sm:pt-9 md:flex-row md:items-start md:gap-12">
      <nav aria-label="Paramètres" className="flex flex-col gap-0.5 md:w-[220px] md:flex-none">
        {groupsFor(me).map((group, index) => (
          <div key={group.label} className="contents">
            <div
              className={cn(
                'px-2.5 pb-2 text-[11px] font-semibold tracking-[0.06em] text-subtle uppercase',
                index === 0 ? 'pt-1' : 'pt-5',
              )}
            >
              {group.label}
            </div>
            {group.entries.map((entry) =>
              'soon' in entry ? (
                <div
                  key={entry.label}
                  aria-disabled="true"
                  className={cn(itemClass, 'cursor-default text-muted-foreground')}
                >
                  <entry.icon className="opacity-60" />
                  {entry.label}
                  <SoonTag />
                </div>
              ) : (
                <Link
                  key={entry.label}
                  to={entry.to}
                  // A connector's own page keeps « Connecteurs » current.
                  activeOptions={{ exact: entry.to !== '/parametres/connecteurs' }}
                  className={cn(
                    itemClass,
                    'text-foreground-2 hover:bg-foreground/5 aria-[current=page]:bg-secondary aria-[current=page]:font-medium aria-[current=page]:text-foreground',
                  )}
                >
                  <entry.icon />
                  {entry.label}
                </Link>
              ),
            )}
          </div>
        ))}
      </nav>
      <div className="flex min-w-0 flex-1 flex-col gap-8">{children}</div>
    </div>
  )
}

export function SettingsHeader({ title, description }: { title: string; description: ReactNode }) {
  return (
    <header>
      <h1 className="text-[22px] font-semibold tracking-[-0.02em]">{title}</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>
    </header>
  )
}

/** A titled group of settings: one card, rows separated by a thin border. */
export function SettingsSection({
  title,
  hint,
  children,
  after,
}: {
  title: string
  /** Beside the title, small and muted. */
  hint?: ReactNode
  children: ReactNode
  /** Under the card, e.g. a warning banner. */
  after?: ReactNode
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id={id} className="text-sm font-medium text-foreground-2">
          {title}
        </h2>
        {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
      </div>
      <div className="divide-y rounded-xl border bg-card">{children}</div>
      {after}
    </section>
  )
}

/** One setting: title and description on the left, its control on the right. */
export function SettingsRow({
  title,
  description,
  icon,
  control,
  children,
  id,
}: {
  title: ReactNode
  description?: ReactNode
  icon?: ReactNode
  control?: ReactNode
  /** Expanded content under the row (a form, a list). */
  children?: ReactNode
  /** Labels the control (aria-labelledby). */
  id?: string
}) {
  return (
    <div className="px-5 py-[18px]">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        {icon ? <div className="text-muted-foreground [&_svg]:size-[18px]">{icon}</div> : null}
        <div className="min-w-48 flex-1">
          <div id={id} className="text-sm font-medium">
            {title}
          </div>
          {description ? (
            <div className="mt-[3px] text-[13px] leading-normal text-muted-foreground">
              {description}
            </div>
          ) : null}
        </div>
        <Fade>{control}</Fade>
      </div>
      <Expand>{children}</Expand>
    </div>
  )
}

/** Free content in a section card (a short explanation, a form). */
export function SettingsBlock({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return <div className={cn('flex flex-col gap-3.5 px-5 py-[18px]', className)}>{children}</div>
}
