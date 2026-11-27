import { MAX_ALLOWED_DOMAINS, normalizeDomain } from '@repo/core'
import { Button } from '@repo/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card'
import { Field } from '@repo/ui/components/field'
import { Switch } from '@repo/ui/components/switch'
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { useId, useState } from 'react'
import { FormMessage } from '#components/auth-shell'
import { api } from '#lib/api'
import { errorMessage, ofName } from '#lib/messages'
import { setupQuery } from '#lib/session'

interface SecuritySettings {
  requireTwoFactor: boolean
  allowedEmailDomains: string[]
}

const securityQuery = queryOptions({
  queryKey: ['organization', 'security'],
  queryFn: () => api<SecuritySettings>('/organization/security'),
})

export const Route = createFileRoute('/_app/parametres')({
  beforeLoad: ({ context }) => {
    if (context.me.role !== 'admin') throw redirect({ to: '/' })
  },
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(securityQuery),
      context.queryClient.ensureQueryData(setupQuery),
    ]),
  head: () => ({ meta: [{ title: 'Paramètres · Ariane' }] }),
  component: Settings,
})

const DOMAIN_ERRORS = {
  invalid: 'Saisissez un domaine, par exemple atelier-nord.fr.',
  public:
    'Les messageries publiques (Gmail, Outlook, Orange…) ne peuvent pas être autorisées : tous leurs utilisateurs pourraient entrer.',
}

function Settings() {
  const { me } = Route.useRouteContext()
  const queryClient = useQueryClient()
  const { data: settings } = useQuery(securityQuery)
  const { data: instance } = useQuery(setupQuery)
  const switchId = useId()
  const [domainError, setDomainError] = useState<string>()

  // Optimistic: the switch and the list change at once, and roll back on error.
  const save = useMutation({
    mutationFn: (changes: Partial<SecuritySettings>) =>
      api<SecuritySettings>('/organization/security', { method: 'PATCH', body: changes }),
    onMutate: async (changes) => {
      await queryClient.cancelQueries({ queryKey: securityQuery.queryKey })
      const previous = queryClient.getQueryData(securityQuery.queryKey)
      if (previous) queryClient.setQueryData(securityQuery.queryKey, { ...previous, ...changes })
      return { previous }
    },
    onError: (_error, _changes, context) => {
      if (context?.previous) queryClient.setQueryData(securityQuery.queryKey, context.previous)
    },
    onSuccess: (saved) => queryClient.setQueryData(securityQuery.queryKey, saved),
  })

  if (!settings) return null
  const canRequire = me.security.twoFactorEnabled || settings.requireTwoFactor
  const domains = settings.allowedEmailDomains

  return (
    <main className="mx-auto grid w-full max-w-2xl content-start gap-6 px-4 py-10">
      <div className="grid gap-1">
        <h1 className="text-lg font-semibold tracking-[-0.02em]">Paramètres</h1>
        <p className="text-[13px] text-muted-foreground">
          Sécurité {me.organization ? ofName(me.organization.name) : 'de l’organisation'}
        </p>
      </div>
      <FormMessage>{save.error ? errorMessage(save.error) : null}</FormMessage>

      <Card>
        <CardContent className="flex items-start justify-between gap-6">
          <div className="grid gap-1">
            <label htmlFor={switchId} className="text-[15px] font-semibold">
              Exiger la double authentification
            </label>
            <p id={`${switchId}-hint`} className="text-[13px] text-muted-foreground">
              Chaque membre qui se connecte avec un mot de passe devra l’activer avant d’accéder à
              Ariane. Les connexions par Google, Microsoft ou le SSO s’appuient sur votre
              fournisseur.
              {canRequire ? null : (
                <>
                  {' '}
                  Activez-la d’abord sur{' '}
                  <Link to="/compte" className="text-foreground underline underline-offset-2">
                    votre compte
                  </Link>
                  .
                </>
              )}
            </p>
          </div>
          <Switch
            id={switchId}
            aria-describedby={`${switchId}-hint`}
            checked={settings.requireTwoFactor}
            disabled={!canRequire}
            onCheckedChange={(checked) => save.mutate({ requireTwoFactor: checked })}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Domaines autorisés</CardTitle>
          <CardDescription>
            Les personnes dont l’adresse se termine par un de ces domaines peuvent se connecter avec
            Google, Microsoft ou le SSO de l’entreprise sans invitation. Elles rejoignent
            l’organisation comme membres.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {instance && instance.providers.length === 0 ? (
            <p className="rounded-[10px] border bg-background px-3 py-2.5 text-[13px] text-muted-foreground">
              Aucun fournisseur n’est configuré sur ce serveur : ces domaines serviront dès que
              Google, Microsoft ou un SSO le sera.
            </p>
          ) : null}
          {domains.length > 0 ? (
            <ul aria-label="Domaines autorisés" className="flex flex-wrap gap-2">
              {domains.map((domain) => (
                <li
                  key={domain}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border bg-background pr-1 pl-3 text-[13px]"
                >
                  {domain}
                  <button
                    type="button"
                    aria-label={`Retirer ${domain}`}
                    onClick={() =>
                      save.mutate({ allowedEmailDomains: domains.filter((d) => d !== domain) })
                    }
                    className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                  >
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      aria-hidden="true"
                    >
                      <path d="M6 6l12 12M18 6 6 18" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-muted-foreground">
              Aucun domaine : seules les personnes invitées peuvent entrer.
            </p>
          )}
          {domains.length < MAX_ALLOWED_DOMAINS ? (
            <form
              noValidate
              className="flex flex-wrap items-start gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                const form = event.currentTarget
                const input = new FormData(form).get('domain')?.toString() ?? ''
                const result = normalizeDomain(input)
                if ('error' in result) {
                  setDomainError(DOMAIN_ERRORS[result.error])
                  return
                }
                setDomainError(undefined)
                form.reset()
                if (!domains.includes(result.domain)) {
                  save.mutate({ allowedEmailDomains: [...domains, result.domain] })
                }
              }}
            >
              <Field
                label="Ajouter un domaine"
                name="domain"
                placeholder="atelier-nord.fr"
                autoCapitalize="off"
                spellCheck={false}
                className="min-w-56 flex-1"
                error={domainError}
              />
              <Button type="submit" variant="outline" className="mt-[19px]">
                Ajouter
              </Button>
            </form>
          ) : null}
        </CardContent>
      </Card>
    </main>
  )
}
