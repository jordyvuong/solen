import { Button } from '@repo/ui/components/button'
import { Kbd } from '@repo/ui/components/kbd'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@repo/ui/components/sheet'
import { TooltipProvider } from '@repo/ui/components/tooltip'
import { useMatches } from '@tanstack/react-router'
import { Menu, Search } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import type { Me } from '#lib/session'
import { CommandPalette } from './command-palette'
import { Sidebar } from './sidebar'

const SIDEBAR_KEY = 'ariane.sidebar'

function readSidebarPreference() {
  try {
    return localStorage.getItem(SIDEBAR_KEY) !== 'closed'
  } catch {
    return true
  }
}

/** Page name from the deepest route that declares one (`staticData.title`). */
function usePageTitle() {
  const matches = useMatches()
  return matches.findLast((match) => match.staticData.title)?.staticData.title ?? 'Accueil'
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
  const title = usePageTitle()
  const [sidebarOpen, setSidebarOpen] = useState(readSidebarPreference)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)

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

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-dvh bg-background lg:gap-1 lg:py-2.5 lg:pr-2.5">
        <div
          className={`hidden flex-none overflow-y-auto lg:block ${sidebarOpen ? 'w-[264px]' : 'w-14'}`}
        >
          <Sidebar
            me={me}
            collapsed={!sidebarOpen}
            onToggle={toggleSidebar}
            onSignOut={onSignOut}
          />
        </div>

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-panel lg:rounded-2xl lg:border">
          <header className="flex h-16 flex-none items-center gap-3 border-b px-3 sm:px-5 lg:gap-5">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              aria-label="Ouvrir le menu"
              onClick={() => setSheetOpen(true)}
            >
              <Menu aria-hidden />
            </Button>
            <p className="min-w-0 truncate text-[15px] lg:w-[228px] lg:flex-none">
              <span className="hidden text-muted-foreground sm:inline">
                {me.organization?.name ?? 'Ariane'} /{' '}
              </span>
              <span className="font-medium">{title}</span>
            </p>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-keyshortcuts="Control+K"
              className="mx-auto hidden h-10 max-w-[560px] flex-auto items-center gap-2.5 rounded-[10px] border bg-card pr-2 pl-3.5 text-sm text-muted-foreground outline-none hover:border-input focus-visible:ring-[3px] focus-visible:ring-ring/18 md:flex"
            >
              <Search aria-hidden className="size-4" />
              <span className="flex-1 truncate text-left">
                Rechercher une tâche, un document, une personne
              </span>
              <Kbd aria-hidden>Ctrl K</Kbd>
            </button>
            <Button
              variant="ghost"
              size="icon"
              className="ml-auto md:hidden"
              aria-label="Rechercher"
              onClick={() => setPaletteOpen(true)}
            >
              <Search aria-hidden />
            </Button>
            {/* "Nouvelle tâche" (T) joins the bar once a project exists to hold tasks. */}
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        </div>
      </div>

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="left" className="w-[284px] gap-0 overflow-y-auto p-0">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <SheetDescription className="sr-only">Navigation principale et compte</SheetDescription>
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
    </TooltipProvider>
  )
}
