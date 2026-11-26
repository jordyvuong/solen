import type { ReactNode } from 'react'
import { ofName } from '#lib/messages'
import { Logo } from './logo'

/**
 * Layout of the signed-out screens, from the sign-in mockup: centered mark and
 * title, a 400 px column, hatching fading toward the center, hosting footer.
 */
export function AuthShell({
  title,
  description,
  organizationName,
  children,
  footer,
}: {
  title: string
  description?: ReactNode
  /** Shown in the hosting note; null before the first setup. */
  organizationName?: string | null
  children: ReactNode
  footer?: ReactNode
}) {
  return (
    <div className="relative flex min-h-dvh flex-col">
      <div
        aria-hidden="true"
        className="hatch pointer-events-none fixed inset-0 opacity-50 [mask-image:radial-gradient(60%_55%_at_50%_45%,transparent_35%,#000_100%)]"
      />
      <main className="relative flex flex-1 items-center justify-center px-6 py-10">
        <div className="flex w-full max-w-[400px] flex-col gap-7">
          <header className="flex flex-col items-center gap-4 text-center">
            <Logo />
            <div>
              <h1 className="text-2xl font-semibold tracking-[-0.02em]">{title}</h1>
              {description ? (
                <p className="mt-2 text-sm text-muted-foreground">{description}</p>
              ) : null}
            </div>
          </header>
          {children}
          {footer ? (
            <div className="text-center text-[13px] leading-normal text-muted-foreground">
              {footer}
            </div>
          ) : null}
        </div>
      </main>
      <footer className="relative flex flex-wrap items-center justify-center gap-x-[18px] gap-y-2 px-6 py-[18px] text-xs text-muted-foreground">
        <span className="flex items-center gap-[7px]">
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            className="fill-success"
            aria-hidden="true"
          >
            <path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z" />
          </svg>
          {organizationName
            ? `Données hébergées sur le serveur ${ofName(organizationName)}`
            : 'Données hébergées sur votre serveur'}
        </span>
        <span className="num">
          <span aria-hidden="true" className="mr-[18px] hidden sm:inline">
            ·
          </span>
          Ariane {__APP_VERSION__}
        </span>
      </footer>
    </div>
  )
}

/** Form-level message, announced as soon as it appears. */
export function FormMessage({
  tone = 'error',
  children,
}: {
  tone?: 'error' | 'success'
  children: ReactNode
}) {
  if (!children) return null
  return (
    <p
      role={tone === 'error' ? 'alert' : 'status'}
      className={
        tone === 'error'
          ? 'rounded-[10px] border border-destructive/30 bg-destructive/14 px-3 py-2.5 text-[13px] text-destructive-soft'
          : 'rounded-[10px] border border-success/30 bg-success/14 px-3 py-2.5 text-[13px] text-success-soft'
      }
    >
      {children}
    </p>
  )
}

/** Link style of the signed-out screens. */
export const authLinkClass = 'text-muted-foreground hover:text-foreground'
