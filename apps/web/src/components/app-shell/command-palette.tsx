import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@repo/ui/components/command'
import { useNavigate } from '@tanstack/react-router'
import { LogOut } from 'lucide-react'
import { GearIcon, HomeIcon, PersonIcon, ShieldIcon, SidebarIcon } from '#components/icons'
import type { Me } from '#lib/session'

/**
 * Ctrl K palette. For now it reaches the existing pages and actions; tasks,
 * documents and people will be searchable once they exist.
 */
export function CommandPalette({
  me,
  open,
  onOpenChange,
  sidebarOpen,
  onToggleSidebar,
  onSignOut,
}: {
  me: Me
  open: boolean
  onOpenChange: (open: boolean) => void
  sidebarOpen: boolean
  onToggleSidebar: () => void
  onSignOut: () => void
}) {
  const navigate = useNavigate()
  const run = (action: () => void) => () => {
    onOpenChange(false)
    action()
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Palette de commandes"
      description="Aller à une page ou lancer une action"
      showCloseButton={false}
    >
      {/* base-nova: CommandDialog does not provide the Command root itself. */}
      <Command>
        <CommandInput placeholder="Rechercher une page ou une action…" />
        <CommandList>
          <CommandEmpty>
            Aucun résultat. La recherche dans les tâches, documents et personnes arrivera avec les
            projets.
          </CommandEmpty>
          <CommandGroup heading="Aller à">
            <CommandItem onSelect={run(() => navigate({ to: '/' }))}>
              <HomeIcon />
              Ce qui m’attend
            </CommandItem>
            <CommandItem onSelect={run(() => navigate({ to: '/compte' }))}>
              <PersonIcon />
              Mon compte
            </CommandItem>
            <CommandItem
              keywords={['2fa', 'double authentification', 'mot de passe']}
              onSelect={run(() => navigate({ to: '/compte/securite' }))}
            >
              <ShieldIcon />
              Sécurité du compte
            </CommandItem>
            {me.role === 'admin' ? (
              <CommandItem
                keywords={['organisation', 'domaines', 'sécurité']}
                onSelect={run(() => navigate({ to: '/parametres' }))}
              >
                <GearIcon />
                Paramètres de l’organisation
              </CommandItem>
            ) : null}
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Actions">
            <CommandItem onSelect={run(onToggleSidebar)}>
              <SidebarIcon />
              {sidebarOpen ? 'Replier le menu' : 'Afficher le menu'}
              <CommandShortcut>Ctrl B</CommandShortcut>
            </CommandItem>
            <CommandItem onSelect={run(onSignOut)}>
              <LogOut />
              Se déconnecter
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
