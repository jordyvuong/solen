import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Outlet, redirect, useNavigate } from '@tanstack/react-router'
import { AppShell } from '#components/app-shell/app-shell'
import { authClient } from '#lib/auth-client'
import { useRealtime } from '#lib/realtime'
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
    if (me.security.twoFactorSetupRequired && location.pathname !== '/compte/securite') {
      throw redirect({ to: '/compte/securite' })
    }
    return { me }
  },
  component: AppLayout,
})

function AppLayout() {
  const { me: initial } = Route.useRouteContext()
  // Live copy: a name change or two-factor setup shows at once in the shell.
  const { data: me = initial } = useQuery(meQuery)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  useRealtime()

  const signOut = useMutation({
    mutationFn: () => authClient.signOut(),
    onSettled: async () => {
      // Nothing from the previous user may stay in memory.
      queryClient.clear()
      await navigate({ to: '/connexion' })
    },
  })

  return (
    <AppShell me={me ?? initial} onSignOut={() => signOut.mutate()}>
      <Outlet />
    </AppShell>
  )
}
