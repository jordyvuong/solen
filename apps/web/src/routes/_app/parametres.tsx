import { MAX_ALLOWED_DOMAINS, normalizeDomain } from '@repo/core'
import { Alert, AlertDescription } from '@repo/ui/components/alert'
import { Button } from '@repo/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@repo/ui/components/dialog'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@repo/ui/components/empty'
import { Input } from '@repo/ui/components/input'
import { Switch } from '@repo/ui/components/switch'
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { CircleAlert } from 'lucide-react'
import { useState } from 'react'
import { FormMessage } from '#components/auth-shell'
import { GlobeIcon } from '#components/icons'
import {
  SettingsBlock,
  SettingsHeader,
  SettingsLayout,
  SettingsRow,
  SettingsSection,
} from '#components/settings'
import { api } from '#lib/api'
import { errorMessage } from '#lib/messages'
import { meQuery, setupQuery } from '#lib/session'

interface SecuritySettings {
  requireTwoFactor: boolean
  allowedEmailDomains: string[]
}

const securityQuery = queryOptions({
  queryKey: ['organization', 'security'],
  queryFn: () => api<SecuritySettings>('/organization/security'),
})

export const Route = createFileRoute('/_app/parametres')({
  staticData: { title: 'Paramètres' },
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
  const { me: initial } = Route.useRouteContext()
  const { data: me = initial } = useQuery(meQuery)
  const queryClient = useQueryClient()
  const { data: settings } = useQuery(securityQuery)
  const { data: instance } = useQuery(setupQuery)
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

  if (!settings || !me) return null
  const canRequire = me.security.twoFactorEnabled || settings.requireTwoFactor
  const domains = settings.allowedEmailDomains
  const organization = me.organization?.name ?? 'l’organisation'

  return (
    <SettingsLayout me={me}>
      <SettingsHeader
        title="Sécurité"
        description={`Qui peut se connecter à ${organization}, et comment.`}
      />
      {save.error ? <FormMessage>{errorMessage(save.error)}</FormMessage> : null}

      <SettingsSection title="Connexion">
        <SettingsRow
          id="require-two-factor"
          title="Double authentification obligatoire"
          description={
            canRequire ? (
              'Pour les membres qui se connectent avec un mot de passe. Google, Microsoft et le SSO appliquent leurs propres règles.'
            ) : (
              <>
                Pour les membres qui se connectent avec un mot de passe. Activez-la d’abord sur{' '}
                <Link
                  to="/compte/securite"
                  className="text-foreground underline underline-offset-2"
                >
                  votre compte
                </Link>
                .
              </>
            )
          }
          control={
            <Switch
              aria-labelledby="require-two-factor"
              checked={settings.requireTwoFactor}
              disabled={!canRequire}
              onCheckedChange={(checked) => save.mutate({ requireTwoFactor: checked })}
            />
          }
        />
      </SettingsSection>

      <SettingsSection
        title="Domaines autorisés"
        after={
          instance && instance.providers.length === 0 ? (
            <Alert variant="warning" role="note">
              <CircleAlert />
              {/* The action is long: under the text rather than in AlertAction (top-right). */}
              <AlertDescription>
                Aucun fournisseur de connexion n’est encore configuré : les domaines serviront dès
                qu’il le sera.
                <div className="mt-1.5">
                  <ProvidersHelp />
                </div>
              </AlertDescription>
            </Alert>
          ) : null
        }
      >
        <SettingsBlock>
          <p className="text-[13px] leading-normal text-muted-foreground">
            Une personne dont l’adresse se termine par un de ces domaines rejoint l’organisation
            comme membre dès sa première connexion par Google, Microsoft ou SSO, sans invitation.
          </p>
          {domains.length < MAX_ALLOWED_DOMAINS ? (
            <form
              noValidate
              className="flex items-start gap-2"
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
              <div className="grid flex-1 gap-1">
                <div className="relative">
                  <span
                    aria-hidden="true"
                    className="absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground"
                  >
                    @
                  </span>
                  <Input
                    name="domain"
                    aria-label="Domaine à autoriser"
                    aria-invalid={domainError ? true : undefined}
                    aria-describedby={domainError ? 'domain-error' : undefined}
                    placeholder="atelier-nord.fr"
                    autoCapitalize="off"
                    spellCheck={false}
                    className="pl-7"
                    onChange={() => setDomainError(undefined)}
                  />
                </div>
                {domainError ? (
                  <p id="domain-error" className="text-[13px] text-destructive-soft">
                    {domainError}
                  </p>
                ) : null}
              </div>
              <Button type="submit" variant="outline">
                Ajouter
              </Button>
            </form>
          ) : null}
        </SettingsBlock>
        {domains.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <GlobeIcon />
              </EmptyMedia>
              <EmptyTitle>Aucun domaine</EmptyTitle>
              <EmptyDescription>
                Seules les personnes invitées peuvent rejoindre {organization}.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          domains.map((domain) => (
            <SettingsRow
              key={domain}
              icon={<GlobeIcon />}
              title={domain}
              control={
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Retirer ${domain}`}
                  onClick={() =>
                    save.mutate({ allowedEmailDomains: domains.filter((d) => d !== domain) })
                  }
                >
                  Retirer
                </Button>
              }
            />
          ))
        )}
      </SettingsSection>
    </SettingsLayout>
  )
}

/** Providers are set by the server's administrator, in its environment file. */
function ProvidersHelp() {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        Configurer Google, Microsoft ou SSO
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Configurer un fournisseur de connexion</DialogTitle>
          <DialogDescription>
            Les fournisseurs se règlent sur le serveur, dans son fichier d’environnement, puis au
            redémarrage d’Ariane.
          </DialogDescription>
        </DialogHeader>
        <ol className="grid list-decimal gap-2 pl-5 text-[13px] text-foreground-2">
          <li>
            Créez une application chez le fournisseur (Google Cloud, Microsoft Entra ID, ou votre
            serveur OpenID Connect).
          </li>
          <li>
            Déclarez l’adresse de retour{' '}
            <code className="text-foreground">
              {window.location.origin}/api/auth/callback/google
            </code>{' '}
            (ou <code className="text-foreground">microsoft</code>,{' '}
            <code className="text-foreground">oidc</code>).
          </li>
          <li>
            Renseignez l’identifiant et le secret dans les variables{' '}
            <code className="text-foreground">GOOGLE_*</code>,{' '}
            <code className="text-foreground">MICROSOFT_*</code> ou{' '}
            <code className="text-foreground">OIDC_*</code>, puis redémarrez Ariane.
          </li>
        </ol>
      </DialogContent>
    </Dialog>
  )
}
