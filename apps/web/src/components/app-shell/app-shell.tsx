import { Button } from '@repo/ui/components/button'
import { Kbd } from '@repo/ui/components/kbd'
import { shortcutAria, shortcutLabel } from '#lib/shortcuts'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@repo/ui/components/sheet'
import { Toaster } from '@repo/ui/components/sonner'
import { TooltipProvider } from '@repo/ui/components/tooltip'
import { useCanGoBack, useMatches, useRouter } from '@tanstack/react-router'
import { Menu, Search, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { NewProjectProvider } from '#components/new-project-dialog'
import { WhatsNewProvider } from '#components/whats-new'
import { usePointerFocusRelease } from '#lib/pointer-focus'
import { useScrollFade } from '#lib/scroll-fade'
import type { Me } from '#lib/session'
import { CommandPalette } from './command-palette'
import { Sidebar } from './sidebar'
import { TopBarSlotContext } from './top-bar-context'

const SIDEBAR_KEY = 'solen.sidebar'

function readSidebarPreference() {
  try {
    return localStorage.getItem(SIDEBAR_KEY) !== 'closed'
  } catch {
    return true
  }
}

/**
 * Breadcrumb of the deepest route that declares a page name (`staticData.title`),
 * followed by the item it shows when its loader returns one (`{ crumb }`, a project),
 * and the part of that item it shows (`{ section }`: "Vincennes / Tâches").
 */
function usePageCrumbs() {
  const matches = useMatches()
  const match = matches.findLast((m) => m.staticData.title)
  const data = match?.loaderData as { crumb?: string; section?: string } | undefined
  return {
    title: match?.staticData.title ?? 'Accueil',
    crumb: data?.crumb,
    section: data?.section,
    focus: match?.staticData.focus ?? false,
  }
}

/** Closes a focus screen: back where the user came from, or home. */
function useClose() {
  const router = useRouter()
  const canGoBack = useCanGoBack()
  return () => (canGoBack ? router.history.back() : void router.navigate({ to: '/' }))
}

/**
 * Signed-in layout: the single side menu (DESIGN.md, collapsible to icons with
 * Ctrl B), then a rounded window with the top bar (breadcrumb and Ctrl K search)
 * and the page. Below 1024 px the menu moves into a side sheet.
 */
export function AppShell({
  me,
  onSignOut,
  children,
}: {
  me: Me
  onSignOut: () => void
  children: ReactNode
}) {
  const { title, crumb, section, focus } = usePageCrumbs()
  const close = useClose()
  const [sidebarOpen, setSidebarOpen] = useState(readSidebarPreference)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [topBarSlot, setTopBarSlot] = useState<HTMLElement | null>(null)

  function toggleSidebar() {
    setSidebarOpen((open) => {
      try {
        localStorage.setItem(SIDEBAR_KEY, open ? 'closed' : 'open')
      } catch {
        // Private browsing: the preference lasts for this page only.
      }
      return !open
    })
  }

  usePointerFocusRelease()
  const fadeSidebar = useScrollFade<HTMLDivElement>()
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      const key = event.key.toLowerCase()
      if (key === 'k') {
        event.preventDefault()
        setPaletteOpen((open) => !open)
      } else if (key === 'b') {
        event.preventDefault()
        toggleSidebar()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Esc closes a focus screen, unless a field, menu or dialog is using it.
  useEffect(() => {
    if (!focus) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || paletteOpen) return
      const target = event.target as HTMLElement | null
      if (
        target?.closest('input, textarea, select, [role="listbox"], [role="menu"], [role="dialog"]')
      ) {
        return
      }
      close()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [focus, paletteOpen, close])

  return (
    <TooltipProvider delay={300}>
      <NewProjectProvider>
        <WhatsNewProvider>
          <div
            // Relative and clipped: nothing inside (a screen-reader text, a hidden input) can
            // land below the frame and make the whole window scroll.
            className="relative flex h-dvh overflow-hidden bg-background lg:gap-2.5 lg:p-2.5"
          >
            {focus ? null : (
              <div
                ref={fadeSidebar}
                className={`scrollbar-none scroll-fade-y relative hidden flex-none overflow-y-auto lg:block ${sidebarOpen ? 'w-[240px]' : 'w-14'}`}
              >
                <Sidebar
                  me={me}
                  collapsed={!sidebarOpen}
                  onToggle={toggleSidebar}
                  onSignOut={onSignOut}
                />
              </div>
            )}

            <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-panel lg:rounded-2xl lg:border">
              {/* From md: three columns, the outer two of equal width, so the search stays centered. */}
              <header className="flex h-16 flex-none items-center gap-3 border-b px-3 sm:px-5 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,520px)_minmax(0,1fr)] lg:gap-5">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  {focus ? null : (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="lg:hidden"
                      aria-label="Ouvrir le menu"
                      onClick={() => setSheetOpen(true)}
                    >
                      <Menu aria-hidden />
                    </Button>
                  )}
                  <p className={`min-w-0 truncate text-[15px] ${section ? 'flex' : ''}`}>
                    {/* Beside a project name, the organization (also atop the menu) waits for wide screens. */}
                    <span
                      className={`hidden text-muted-foreground ${crumb ? '2xl:inline' : 'sm:inline'}`}
                    >
                      {me.organization?.name ?? 'Solen'} /{' '}
                    </span>
                    {crumb && section ? (
                      // The project's name gives way first: the section stays whole.
                      <span className="flex min-w-0">
                        <span className="min-w-0 truncate text-muted-foreground">{crumb}</span>
                        <span className="flex-none whitespace-pre text-muted-foreground"> / </span>
                        <span className="flex-none font-medium">{section}</span>
                      </span>
                    ) : crumb ? (
                      <>
                        <span className="hidden text-muted-foreground sm:inline">{title} / </span>
                        <span className="font-medium">{crumb}</span>
                      </>
                    ) : (
                      <span className="font-medium">{title}</span>
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPaletteOpen(true)}
                  aria-keyshortcuts={shortcutAria(['Mod', 'K'])}
                  className="hidden h-10 w-full items-center gap-2.5 rounded-[10px] border bg-card pr-2 pl-3.5 text-sm text-muted-foreground outline-none hover:border-input focus-visible:ring-[3px] focus-visible:ring-ring/18 md:flex"
                >
                  <Search aria-hidden className="size-4" />
                  <span className="flex-1 truncate text-left">
                    Rechercher une tâche, un document, une personne
                  </span>
                  <Kbd aria-hidden>{shortcutLabel(['Mod', 'K'])}</Kbd>
                </button>
                <div className="flex flex-none items-center justify-end gap-2.5">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="md:hidden"
                    aria-label="Rechercher"
                    onClick={() => setPaletteOpen(true)}
                  >
                    <Search aria-hidden />
                  </Button>
                  {focus ? (
                    <span className="flex items-center gap-2.5 text-[13px] text-muted-foreground">
                      <span className="hidden whitespace-nowrap lg:inline">Échap pour fermer</span>
                      <Button variant="outline" size="icon" aria-label="Fermer" onClick={close}>
                        <X aria-hidden />
                      </Button>
                    </span>
                  ) : null}
                  {/* The page's main action ("Nouvelle tâche" on the board): TopBarAction. */}
                  <div ref={setTopBarSlot} className="contents" />
                </div>
              </header>

              <TopBarSlotContext value={topBarSlot}>
                <div className="relative min-h-0 flex-1 overflow-y-auto">{children}</div>
              </TopBarSlotContext>
            </div>
          </div>

          <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
            <SheetContent side="left" className="w-[284px] gap-0 overflow-y-auto p-0">
              <SheetTitle className="sr-only">Menu</SheetTitle>
              <SheetDescription className="sr-only">
                Navigation principale et compte
              </SheetDescription>
              <Sidebar me={me} onNavigate={() => setSheetOpen(false)} onSignOut={onSignOut} />
            </SheetContent>
          </Sheet>

          <CommandPalette
            me={me}
            open={paletteOpen}
            onOpenChange={setPaletteOpen}
            sidebarOpen={sidebarOpen}
            onToggleSidebar={toggleSidebar}
            onSignOut={onSignOut}
          />
          {/* Solen is always dark (index.html): no next-themes provider to read the theme from. */}
          <Toaster theme="dark" position="bottom-center" />
        </WhatsNewProvider>
      </NewProjectProvider>
    </TooltipProvider>
  )
}
