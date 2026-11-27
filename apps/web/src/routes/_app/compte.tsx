import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Outlet } from '@tanstack/react-router'
import { SettingsLayout } from '#components/settings'
import { meQuery } from '#lib/session'

export const Route = createFileRoute('/_app/compte')({
  staticData: { title: 'Mon compte' },
  component: AccountLayout,
})

function AccountLayout() {
  const { me: initial } = Route.useRouteContext()
  const { data: me = initial } = useQuery(meQuery)
  return (
    <SettingsLayout me={me ?? initial}>
      <Outlet />
    </SettingsLayout>
  )
}
