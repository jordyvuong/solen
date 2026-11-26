import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'
import { meQuery, setupQuery } from '#lib/session'

/** Signed-out screens: a signed-in user goes straight to the app. */
export const Route = createFileRoute('/_auth')({
  beforeLoad: async ({ context }) => {
    const [me, instance] = await Promise.all([
      context.queryClient.ensureQueryData(meQuery),
      context.queryClient.fetchQuery(setupQuery),
    ])
    if (me) throw redirect({ to: '/' })
    return { instance }
  },
  component: Outlet,
})
