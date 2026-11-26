import { Button } from '@repo/ui/components/button'
import { Field } from '@repo/ui/components/field'
import { Kbd } from '@repo/ui/components/kbd'
import { useMutation } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { z } from 'zod'
import { AuthShell, authLinkClass, FormMessage } from '#components/auth-shell'
import { authClient } from '#lib/auth-client'
import { readForm, type FieldErrors } from '#lib/form'
import { errorMessage, fields } from '#lib/messages'

export const Route = createFileRoute('/_auth/mot-de-passe-oublie')({
  head: () => ({ meta: [{ title: 'Mot de passe oublié · Ariane' }] }),
  component: ForgotPassword,
})

const forgotSchema = z.object({ email: fields.email })

function ForgotPassword() {
  const { instance } = Route.useRouteContext()
  const [errors, setErrors] = useState<FieldErrors>({})

  const request = useMutation({
    mutationFn: async ({ email }: z.infer<typeof forgotSchema>) => {
      const { error } = await authClient.requestPasswordReset({
        email,
        redirectTo: `${window.location.origin}/nouveau-mot-de-passe`,
      })
      if (error) throw error
      return email
    },
  })

  const backToSignIn = (
    <Link to="/connexion" className={authLinkClass}>
      Retour à la connexion
    </Link>
  )

  if (request.isSuccess) {
    return (
      <AuthShell
        title="Vérifiez vos e-mails"
        description={
          <>
            Si un compte existe pour <span className="text-foreground">{request.data}</span>, un
            lien pour choisir un nouveau mot de passe vient d’y être envoyé. Il est valable une
            heure.
          </>
        }
        organizationName={instance.organizationName}
        footer={backToSignIn}
      >
        {null}
      </AuthShell>
    )
  }

  return (
    <AuthShell
      title="Mot de passe oublié"
      description="Saisissez votre adresse : nous vous enverrons un lien pour en choisir un nouveau."
      organizationName={instance.organizationName}
      footer={backToSignIn}
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          const { data, errors } = readForm(forgotSchema, event.currentTarget)
          setErrors(errors ?? {})
          if (data) request.mutate(data)
        }}
      >
        <FormMessage>{request.error ? errorMessage(request.error) : null}</FormMessage>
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
        <Button type="submit" size="lg" disabled={request.isPending} aria-keyshortcuts="Enter">
          {request.isPending ? 'Envoi…' : 'Envoyer le lien'}
          <Kbd aria-hidden>Entrée</Kbd>
        </Button>
      </form>
    </AuthShell>
  )
}
