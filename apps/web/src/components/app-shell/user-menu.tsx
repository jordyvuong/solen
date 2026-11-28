import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import { cn } from '@repo/ui/lib/utils'
import { Link } from '@tanstack/react-router'
import { LogOut } from 'lucide-react'
import { GearIcon, PersonIcon } from '#components/icons'
import { ROLE_LABELS } from '#lib/messages'
import type { Me } from '#lib/session'

function initials(name: string) {
  const parts = name.trim().split(/\s+/)
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')).toUpperCase()
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-[30px] shrink-0 items-center justify-center rounded-full bg-[#E4E4E7] text-[11px] font-semibold text-[#111113]',
        className,
      )}
    >
      {initials(name)}
    </span>
  )
}

/** Profile at the bottom of the side menu; opens the account menu. */
export function UserMenu({
  me,
  onSignOut,
  compact = false,
}: {
  me: Me
  onSignOut: () => void
  /** Collapsed menu: the avatar alone. */
  compact?: boolean
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Compte de ${me.user.name}`}
        className={cn(
          'flex items-center gap-2.5 rounded-lg text-left outline-none hover:bg-foreground/5 focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:bg-secondary',
          compact ? 'size-10 justify-center' : 'h-11 w-full px-1.5',
        )}
      >
        <Avatar name={me.user.name} />
        {compact ? null : (
          <>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-[13px] font-medium">{me.user.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{me.user.email}</span>
            </span>
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={compact ? 'right' : 'top'}
        align={compact ? 'end' : 'start'}
        sideOffset={8}
        className="min-w-60"
      >
        {/* Base UI: a menu label belongs to a group. */}
        <DropdownMenuGroup>
          <DropdownMenuLabel className="grid gap-0.5 font-normal">
            <span className="truncate text-sm font-medium">{me.user.name}</span>
            <span className="truncate text-xs text-muted-foreground">{me.user.email}</span>
            {me.role ? (
              <span className="truncate text-xs text-muted-foreground">
                {ROLE_LABELS[me.role]} · {me.organization?.name}
              </span>
            ) : null}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem render={<Link to="/compte" />}>
          <PersonIcon />
          Mon compte
        </DropdownMenuItem>
        {me.role === 'admin' ? (
          <DropdownMenuItem render={<Link to="/parametres" />}>
            <GearIcon />
            Paramètres
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onSignOut}>
          <LogOut />
          Se déconnecter
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
