import { Button } from '@repo/ui/components/button'
import { TextField } from '@repo/ui/components/text-field'
import { Kbd } from '@repo/ui/components/kbd'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { z } from 'zod'
import { AuthShell, FormMessage } from '#components/auth-shell'
import { api } from '#lib/api'
import { authClient } from '#lib/auth-client'
import { readForm, type FieldErrors } from '#lib/form'
import { errorMessage, fields, PASSWORD_HINT } from '#lib/messages'
import { meQuery, setupQuery } from '#lib/session'

export const Route = createFileRoute('/_auth/installation')({
  beforeLoad: ({ context }) => {
    if (!context.instance.needsSetup) throw redirect({ to: '/connexion' })
  },
  head: () => ({ meta: [{ title: 'Installation · Ariane' }] }),
  component: Setup,
})

const setupSchema = z.object({
  organizationName: z
    .string()
    .trim()
    .min(1, 'Saisissez le nom de votre organisation.')
    .max(100, '100 caractères au maximum.'),
  name: fields.name,
  email: fields.email,
  password: fields.newPassword,
})

function Setup() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [errors, setErrors] = useState<FieldErrors>({})

  const setup = useMutation({
    mutationFn: async (input: z.infer<typeof setupSchema>) => {
      await api('/setup', { method: 'POST', body: input })
      const { error } = await authClient.signIn.email({
        email: input.email,
        password: input.password,
      })
      if (error) throw error
    },
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: meQuery.queryKey })
      queryClient.removeQueries({ queryKey: setupQuery.queryKey })
      await navigate({ to: '/' })
    },
  })

  return (
    <AuthShell
      title="Installer Ariane"
      description="Créez votre organisation et le compte administrateur. Vous inviterez votre équipe ensuite."
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          const { data, errors } = readForm(setupSchema, event.currentTarget)
          setErrors(errors ?? {})
          if (data) setup.mutate(data)
        }}
      >
        <FormMessage>{setup.error ? errorMessage(setup.error) : null}</FormMessage>
        <TextField
          label="Organisation"
          name="organizationName"
          autoComplete="organization"
          placeholder="Atelier Nord"
          autoFocus
          error={errors.organizationName}
        />
        <TextField label="Votre nom" name="name" autoComplete="name" error={errors.name} />
        <TextField
          label="E-mail professionnel"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="prenom@entreprise.fr"
          error={errors.email}
        />
        <TextField
          label="Mot de passe"
          name="password"
          type="password"
          autoComplete="new-password"
          hint={PASSWORD_HINT}
          error={errors.password}
        />
        <Button type="submit" size="lg" disabled={setup.isPending} aria-keyshortcuts="Enter">
          {setup.isPending ? 'Création…' : 'Créer l’organisation'}
          <Kbd aria-hidden>Entrée</Kbd>
        </Button>
      </form>
    </AuthShell>
  )
}
