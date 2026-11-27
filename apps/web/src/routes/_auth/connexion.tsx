import { Button } from '@repo/ui/components/button'
import { Field } from '@repo/ui/components/field'
import { Kbd } from '@repo/ui/components/kbd'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, redirect, useRouter } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { z } from 'zod'
import { AuthShell, authLinkClass, FormMessage } from '#components/auth-shell'
import { SignInProviders } from '#components/sign-in-providers'
import { authClient } from '#lib/auth-client'
import { readForm, type FieldErrors } from '#lib/form'
import { errorMessage, fields, signInRedirectMessage } from '#lib/messages'
import { meQuery, safeRedirect, type SignInProviderId } from '#lib/session'

const searchSchema = z.object({
  redirect: z.string().optional(),
  /** Set after a password reset, to confirm it on this screen. */
  reset: z.literal('ok').optional(),
  /** Set by the server when a provider or a sign-in link fails. */
  error: z.string().optional(),
})

export const Route = createFileRoute('/_auth/connexion')({
  validateSearch: searchSchema,
  beforeLoad: ({ context }) => {
    if (context.instance.needsSetup) throw redirect({ to: '/installation' })
  },
  head: () => ({ meta: [{ title: 'Connexion · Ariane' }] }),
  component: SignIn,
})

const signInSchema = z.object({
  email: fields.email,
  password: fields.currentPassword,
  // Unchecked: the session ends with the browser.
  rememberMe: z
    .literal('on')
    .optional()
    .transform((value) => value === 'on'),
})

function SignIn() {
  const search = Route.useSearch()
  const { instance } = Route.useRouteContext()
  const router = useRouter()
  const queryClient = useQueryClient()
  const [errors, setErrors] = useState<FieldErrors>({})
  const emailRef = useRef<HTMLInputElement>(null)
  const target = safeRedirect(search.redirect)

  const signIn = useMutation({
    mutationFn: async (input: z.infer<typeof signInSchema>) => {
      const { data, error } = await authClient.signIn.email(input)
      if (error) throw error
      return data
    },
    onSuccess: async (data) => {
      if (data && 'twoFactorRedirect' in data && data.twoFactorRedirect) {
        await router.navigate({ to: '/verification', search: { redirect: search.redirect } })
        return
      }
      queryClient.removeQueries({ queryKey: meQuery.queryKey })
      await router.navigate({ href: target })
    },
  })

  const provider = useMutation({
    mutationFn: async (id: SignInProviderId) => {
      const { error } = await authClient.signIn.social({
        provider: id,
        callbackURL: target,
        errorCallbackURL: '/connexion',
      })
      if (error) throw error
      // The browser is now leaving for the provider: keep the button in its pending state.
      await new Promise(() => {})
    },
  })

  const link = useMutation({
    mutationFn: async (email: string) => {
      const { error } = await authClient.signIn.magicLink({
        email,
        callbackURL: target,
        errorCallbackURL: '/connexion',
      })
      if (error) throw error
      return email
    },
  })

  function sendLink() {
    const parsed = fields.email.safeParse(emailRef.current?.value.trim())
    if (!parsed.success) {
      setErrors({ email: 'Saisissez votre e-mail pour recevoir un lien de connexion.' })
      emailRef.current?.focus()
      return
    }
    setErrors({})
    signIn.reset()
    link.mutate(parsed.data)
  }

  const failure = signIn.error ?? provider.error ?? link.error
  const hasProviders = instance.providers.length > 0

  return (
    <AuthShell
      title={instance.organizationName ? `Connexion à ${instance.organizationName}` : 'Connexion'}
      description={
        hasProviders
          ? // Non-breaking hyphen: "e-mail" must not split across lines.
            'Utilisez le compte de votre entreprise ou votre e\u2011mail.'
          : 'Utilisez votre adresse e-mail et votre mot de passe.'
      }
      organizationName={instance.organizationName}
      footer={
        <>
          Pas de compte ? Demandez une invitation à votre administrateur.
          <br />
          Client ou prestataire ? Utilisez le lien reçu par e-mail.
        </>
      }
    >
      <SignInProviders
        providers={instance.providers}
        pending={provider.isPending ? (provider.variables ?? null) : null}
        onSelect={(id) => provider.mutate(id)}
      />
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          const { data, errors } = readForm(signInSchema, event.currentTarget)
          setErrors(errors ?? {})
          link.reset()
          if (data) signIn.mutate(data)
        }}
      >
        {search.reset === 'ok' && !failure ? (
          <FormMessage tone="success">
            Mot de passe modifié. Connectez-vous avec le nouveau.
          </FormMessage>
        ) : null}
        {link.isSuccess ? (
          <FormMessage tone="success">
            Si un compte existe pour {link.data}, un lien de connexion vient de lui être envoyé. Il
            est valable 15 minutes.
          </FormMessage>
        ) : null}
        <FormMessage>
          {failure
            ? errorMessage(failure)
            : search.error && !link.isSuccess
              ? signInRedirectMessage(search.error)
              : null}
        </FormMessage>
        <Field
          ref={emailRef}
          label="E-mail professionnel"
          name="email"
          type="email"
          size="lg"
          autoComplete="username"
          placeholder="prenom@entreprise.fr"
          autoFocus
          error={errors.email}
        />
        <Field
          label="Mot de passe"
          name="password"
          type="password"
          size="lg"
          autoComplete="current-password"
          error={errors.password}
          aside={
            <Link to="/mot-de-passe-oublie" className={`text-[13px] ${authLinkClass}`}>
              Mot de passe oublié ?
            </Link>
          }
        />
        <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-foreground-2">
          <input
            type="checkbox"
            name="rememberMe"
            defaultChecked
            className="m-0 size-4 accent-primary"
          />
          Rester connecté sur cet appareil
        </label>
        <Button type="submit" size="lg" disabled={signIn.isPending} aria-keyshortcuts="Enter">
          {signIn.isPending ? 'Connexion…' : 'Se connecter'}
          <Kbd aria-hidden>Entrée</Kbd>
        </Button>
        <Button type="button" variant="soft" size="lg" disabled={link.isPending} onClick={sendLink}>
          {link.isPending ? 'Envoi du lien…' : 'Recevoir un lien de connexion par e-mail'}
        </Button>
      </form>
    </AuthShell>
  )
}
