import { Button } from '@repo/ui/components/button'
import { Field } from '@repo/ui/components/field'
import { Kbd } from '@repo/ui/components/kbd'
import { useMutation } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { z } from 'zod'
import { AuthShell, authLinkClass, FormMessage } from '#components/auth-shell'
import { authClient } from '#lib/auth-client'
import { readForm, type FieldErrors } from '#lib/form'
import { errorMessage, fields, PASSWORD_HINT } from '#lib/messages'

// Better Auth redirects here from the emailed link with ?token=… (or ?error=INVALID_TOKEN).
const searchSchema = z.object({
  token: z.string().optional(),
  error: z.string().optional(),
})

export const Route = createFileRoute('/_auth/nouveau-mot-de-passe')({
  validateSearch: searchSchema,
  head: () => ({ meta: [{ title: 'Nouveau mot de passe · Ariane' }] }),
  component: ResetPassword,
})

const resetSchema = z
  .object({ password: fields.newPassword, confirmation: z.string() })
  .refine((value) => value.password === value.confirmation, {
    path: ['confirmation'],
    message: 'Les deux mots de passe ne correspondent pas.',
  })

function ResetPassword() {
  const { token, error: linkError } = Route.useSearch()
  const { instance } = Route.useRouteContext()
  const navigate = useNavigate()
  const [errors, setErrors] = useState<FieldErrors>({})

  const reset = useMutation({
    mutationFn: async ({ password }: z.infer<typeof resetSchema>) => {
      const { error } = await authClient.resetPassword({ newPassword: password, token: token! })
      if (error) throw error
    },
    onSuccess: () => navigate({ to: '/connexion', search: { reset: 'ok' } }),
  })

  if (!token || linkError) {
    return (
      <AuthShell
        title="Lien expiré"
        description="Ce lien a expiré ou a déjà servi. Demandez-en un nouveau : il est valable une heure."
        organizationName={instance.organizationName}
      >
        <Button asChild size="lg">
          <Link to="/mot-de-passe-oublie">Demander un nouveau lien</Link>
        </Button>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      title="Nouveau mot de passe"
      description="Vos autres sessions seront fermées."
      organizationName={instance.organizationName}
      footer={
        <Link to="/connexion" className={authLinkClass}>
          Retour à la connexion
        </Link>
      }
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          const { data, errors } = readForm(resetSchema, event.currentTarget)
          setErrors(errors ?? {})
          if (data) reset.mutate(data)
        }}
      >
        <FormMessage>{reset.error ? errorMessage(reset.error) : null}</FormMessage>
        <Field
          label="Nouveau mot de passe"
          name="password"
          type="password"
          size="lg"
          autoComplete="new-password"
          autoFocus
          hint={PASSWORD_HINT}
          error={errors.password}
        />
        <Field
          label="Confirmation"
          name="confirmation"
          type="password"
          size="lg"
          autoComplete="new-password"
          error={errors.confirmation}
        />
        <Button type="submit" size="lg" disabled={reset.isPending} aria-keyshortcuts="Enter">
          {reset.isPending ? 'Enregistrement…' : 'Enregistrer'}
          <Kbd aria-hidden>Entrée</Kbd>
        </Button>
      </form>
    </AuthShell>
  )
}
