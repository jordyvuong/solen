import { Button } from '@repo/ui/components/button'
import { Field } from '@repo/ui/components/field'
import { Kbd } from '@repo/ui/components/kbd'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, redirect, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { z } from 'zod'
import { AuthShell, authLinkClass, FormMessage } from '#components/auth-shell'
import { authClient } from '#lib/auth-client'
import { readForm, type FieldErrors } from '#lib/form'
import { errorMessage, fields } from '#lib/messages'
import { meQuery, safeRedirect } from '#lib/session'

const searchSchema = z.object({
  redirect: z.string().optional(),
  /** Set after a password reset, to confirm it on this screen. */
  reset: z.literal('ok').optional(),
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

  const signIn = useMutation({
    mutationFn: async (input: z.infer<typeof signInSchema>) => {
      const { error } = await authClient.signIn.email(input)
      if (error) throw error
    },
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: meQuery.queryKey })
      await router.navigate({ href: safeRedirect(search.redirect) })
    },
  })

  return (
    <AuthShell
      title={instance.organizationName ? `Connexion à ${instance.organizationName}` : 'Connexion'}
      description="Utilisez votre adresse e-mail et votre mot de passe."
      organizationName={instance.organizationName}
      footer={
        <>
          Pas de compte ? Demandez une invitation à votre administrateur.
          <br />
          Client ou prestataire ? Utilisez le lien reçu par e-mail.
        </>
      }
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          const { data, errors } = readForm(signInSchema, event.currentTarget)
          setErrors(errors ?? {})
          if (data) signIn.mutate(data)
        }}
      >
        {search.reset === 'ok' && !signIn.error ? (
          <FormMessage tone="success">
            Mot de passe modifié. Connectez-vous avec le nouveau.
          </FormMessage>
        ) : null}
        <FormMessage>{signIn.error ? errorMessage(signIn.error) : null}</FormMessage>
        <Field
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
      </form>
    </AuthShell>
  )
}
