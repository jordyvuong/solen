import { cn } from '@repo/ui/lib/utils'
import { Link, type LinkProps } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { IconComponent } from '#components/app-shell/soon'

/**
 * Column width of a page. Header, tabs and body share it, so they line up;
 * their borders still run across the whole window.
 */
export type PageWidth = 'narrow' | 'wide'

const COLUMN: Record<PageWidth, string> = {
  narrow: 'mx-auto w-full max-w-3xl',
  wide: 'mx-auto w-full max-w-6xl',
}

/** Content header of the Main mockup: 68 px, title with its icon, actions on the right. */
export function PageHeader({
  icon: Icon,
  title,
  width = 'wide',
  children,
}: {
  icon?: IconComponent
  title: string
  width?: PageWidth
  children?: ReactNode
}) {
  return (
    <div className="border-b px-4 sm:px-7">
      <div
        className={cn(
          'flex min-h-[68px] flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3',
          COLUMN[width],
        )}
      >
        <h1 className="flex items-center gap-2.5 text-lg font-semibold">
          {Icon ? <Icon className="size-5 text-muted-foreground" /> : null}
          {title}
        </h1>
        {children}
      </div>
    </div>
  )
}

export type PageTab =
  | { label: string; icon?: IconComponent; to: LinkProps['to']; exact?: boolean }
  | { label: string; icon?: IconComponent; soon: true }

const tabClass =
  'flex h-[50px] items-center gap-2 border-b-2 border-transparent text-sm whitespace-nowrap [&_svg]:size-4'

/** Tabs under the page header. Each tab is a page (a link), so it can be shared. */
export function PageTabs({
  label,
  tabs,
  width = 'wide',
}: {
  label: string
  tabs: PageTab[]
  width?: PageWidth
}) {
  return (
    <div className="border-b px-4 sm:px-7">
      <nav
        aria-label={label}
        className={cn('flex gap-7 overflow-x-auto [scrollbar-width:none]', COLUMN[width])}
      >
        {tabs.map((tab) =>
          'soon' in tab ? (
            <span
              key={tab.label}
              aria-disabled="true"
              className={cn(tabClass, 'cursor-default text-muted-foreground opacity-60')}
            >
              {tab.icon ? <tab.icon /> : null}
              {tab.label}
              <span className="text-[11px] font-medium text-subtle">Bientôt</span>
            </span>
          ) : (
            <Link
              key={tab.label}
              to={tab.to}
              activeOptions={{ exact: tab.exact ?? true }}
              className={cn(
                tabClass,
                'text-muted-foreground hover:text-foreground aria-[current=page]:border-foreground aria-[current=page]:font-medium aria-[current=page]:text-foreground',
              )}
            >
              {tab.icon ? <tab.icon /> : null}
              {tab.label}
            </Link>
          ),
        )}
      </nav>
    </div>
  )
}

export function PageBody({ width = 'wide', children }: { width?: PageWidth; children: ReactNode }) {
  return (
    <div className="px-4 pt-6 pb-9 sm:px-7">
      <div className={cn('flex flex-col gap-7', COLUMN[width])}>{children}</div>
    </div>
  )
}

/** A titled block of the page ("Vue d'ensemble", "À décider"…). */
export function Section({
  title,
  aside,
  children,
}: {
  title: string
  aside?: ReactNode
  children: ReactNode
}) {
  const id = `section-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-4">
        <h2 id={id} className="text-base font-semibold">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  )
}
