import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { FormMessage } from '#components/auth-shell'
import { TwoFactorSettings } from '#components/two-factor-settings'
import { ROLE_LABELS } from '#lib/messages'
import { meQuery } from '#lib/session'

export const Route = createFileRoute('/_app/compte')({
  head: () => ({ meta: [{ title: 'Mon compte · Ariane' }] }),
  component: Account,
})

function Account() {
  const { me: initial } = Route.useRouteContext()
  // Live copy: enabling two-factor authentication updates it.
  const { data: me = initial } = useQuery(meQuery)
  if (!me) return null

  return (
    <main className="mx-auto grid w-full max-w-2xl content-start gap-6 px-4 py-10">
      <h1 className="text-lg font-semibold tracking-[-0.02em]">Mon compte</h1>
      {me.security.twoFactorSetupRequired ? (
        <FormMessage>
          {me.organization?.name ?? 'Votre organisation'} exige la double authentification.
          Activez-la pour accéder à Ariane.
        </FormMessage>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>{me.user.name}</CardTitle>
          <CardDescription>{me.user.email}</CardDescription>
        </CardHeader>
        <CardContent className="text-[13px] text-foreground-2">
          {me.role ? `${ROLE_LABELS[me.role]} · ` : null}
          {me.organization?.name}
        </CardContent>
      </Card>
      <TwoFactorSettings security={me.security} />
    </main>
  )
}
