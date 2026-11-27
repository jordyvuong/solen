import { Button } from '@repo/ui/components/button'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, Outlet, redirect, useNavigate } from '@tanstack/react-router'
import { authClient } from '#lib/auth-client'
import { ROLE_LABELS } from '#lib/messages'
import { meQuery, setupQuery } from '#lib/session'

/** Everything inside the app requires a session; the user is in the route context. */
export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ context, location }) => {
    const me = await context.queryClient.ensureQueryData(meQuery)
    if (!me) {
      const { needsSetup } = await context.queryClient.fetchQuery(setupQuery)
      if (needsSetup) throw redirect({ to: '/installation' })
      throw redirect({
        to: '/connexion',
        search: { redirect: location.href === '/' ? undefined : location.href },
      })
    }
    // The organization requires two-factor authentication: nothing else until it is set up.
    if (me.security.twoFactorSetupRequired && location.pathname !== '/compte') {
      throw redirect({ to: '/compte' })
    }
    return { me }
  },
  component: AppLayout,
})

function AppLayout() {
  const { me } = Route.useRouteContext()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const signOut = useMutation({
    mutationFn: () => authClient.signOut(),
    onSettled: async () => {
      // Nothing from the previous user may stay in memory.
      queryClient.clear()
      await navigate({ to: '/connexion' })
    },
  })

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-16 items-center justify-between gap-4 border-b px-4 sm:px-6">
        <Link to="/" className="truncate text-sm font-semibold">
          {me.organization?.name ?? 'Ariane'}
        </Link>
        <div className="flex min-w-0 items-center gap-3">
          <nav aria-label="Compte" className="flex items-center gap-1">
            {me.role === 'admin' ? (
              <Button variant="ghost" size="sm" asChild>
                <Link to="/parametres" activeProps={{ 'aria-current': 'page' }}>
                  Paramètres
                </Link>
              </Button>
            ) : null}
            <Button variant="ghost" size="sm" asChild>
              <Link to="/compte" activeProps={{ 'aria-current': 'page' }}>
                Mon compte
              </Link>
            </Button>
          </nav>
          <p className="hidden min-w-0 text-right text-[13px] leading-tight sm:block">
            <span className="block truncate font-medium">{me.user.name}</span>
            {me.role ? (
              <span className="block truncate text-muted-foreground">{ROLE_LABELS[me.role]}</span>
            ) : null}
          </p>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => signOut.mutate()}
            disabled={signOut.isPending}
          >
            Se déconnecter
          </Button>
        </div>
      </header>
      <Outlet />
    </div>
  )
}
