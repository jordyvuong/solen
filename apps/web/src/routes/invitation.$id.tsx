import { Button } from '@repo/ui/components/button'
import { Field } from '@repo/ui/components/field'
import { Kbd } from '@repo/ui/components/kbd'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { z } from 'zod'
import { AuthShell, authLinkClass, FormMessage } from '#components/auth-shell'
import { api, ApiError } from '#lib/api'
import { authClient } from '#lib/auth-client'
import { readForm, type FieldErrors } from '#lib/form'
import { errorMessage, fields, PASSWORD_HINT, ROLE_LABELS } from '#lib/messages'
import { meQuery } from '#lib/session'
import { isOrgRole } from '@repo/core'

interface Invitation {
  email: string
  organizationName: string
  inviterName: string
  role: string
  hasAccount: boolean
}

// Reached from the invitation email, signed in or not.
export const Route = createFileRoute('/invitation/$id')({
  loader: async ({ params, context }) => {
    const me = await context.queryClient.ensureQueryData(meQuery)
    try {
      const invitation = await api<Invitation>(`/invitations/${encodeURIComponent(params.id)}`)
      return { me, invitation }
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return { me, invitation: null }
      throw error
    }
  },
  head: () => ({ meta: [{ title: 'Invitation · Ariane' }] }),
  component: InvitationPage,
})

const newAccountSchema = z.object({ name: fields.name, password: fields.newPassword })
const signInSchema = z.object({ password: fields.currentPassword })

function InvitationPage() {
  const { id } = Route.useParams()
  const { me, invitation } = Route.useLoaderData()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [errors, setErrors] = useState<FieldErrors>({})

  const enter = async () => {
    queryClient.removeQueries({ queryKey: meQuery.queryKey })
    await navigate({ to: '/' })
  }

  const create = useMutation({
    mutationFn: async (input: z.infer<typeof newAccountSchema>) => {
      await api(`/invitations/${encodeURIComponent(id)}/accept`, { method: 'POST', body: input })
      const { error } = await authClient.signIn.email({
        email: invitation!.email,
        password: input.password,
      })
      if (error) throw error
    },
    onSuccess: enter,
  })

  const join = useMutation({
    mutationFn: async (password: string | null) => {
      if (password !== null) {
        const { error } = await authClient.signIn.email({ email: invitation!.email, password })
        if (error) throw error
      }
      const { error } = await authClient.organization.acceptInvitation({ invitationId: id })
      if (error) throw error
    },
    onSuccess: enter,
  })

  if (!invitation) {
    return (
      <AuthShell
        title="Invitation introuvable"
        description="Ce lien a expiré ou a déjà été utilisé. Demandez à la personne qui vous a invité de vous renvoyer une invitation."
        footer={
          <Link to="/connexion" className={authLinkClass}>
            Aller à la connexion
          </Link>
        }
      >
        {null}
      </AuthShell>
    )
  }

  const role = isOrgRole(invitation.role) ? ROLE_LABELS[invitation.role] : invitation.role
  const description = (
    <>
      {invitation.inviterName} vous invite à rejoindre{' '}
      <span className="text-foreground">{invitation.organizationName}</span> sur Ariane, avec le
      rôle {role.toLowerCase()}.
    </>
  )
  const title = `Rejoindre ${invitation.organizationName}`
  const emailField = (
    <Field
      label="E-mail professionnel"
      name="email"
      type="email"
      size="lg"
      value={invitation.email}
      readOnly
    />
  )

  // Already signed in with the invited address: one click.
  if (invitation.hasAccount && me?.user.email === invitation.email.toLowerCase()) {
    return (
      <AuthShell
        title={title}
        description={description}
        organizationName={invitation.organizationName}
      >
        <div className="flex flex-col gap-4">
          <FormMessage>{join.error ? errorMessage(join.error) : null}</FormMessage>
          <Button size="lg" onClick={() => join.mutate(null)} disabled={join.isPending} autoFocus>
            {join.isPending ? 'Un instant…' : `Rejoindre ${invitation.organizationName}`}
          </Button>
        </div>
      </AuthShell>
    )
  }

  if (invitation.hasAccount) {
    return (
      <AuthShell
        title={title}
        description={description}
        organizationName={invitation.organizationName}
        footer={
          <Link to="/mot-de-passe-oublie" className={authLinkClass}>
            Mot de passe oublié ?
          </Link>
        }
      >
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            const { data, errors } = readForm(signInSchema, event.currentTarget)
            setErrors(errors ?? {})
            if (data) join.mutate(data.password)
          }}
        >
          <FormMessage>{join.error ? errorMessage(join.error) : null}</FormMessage>
          {me ? (
            <p className="text-[13px] text-muted-foreground">
              Vous êtes connecté en tant que {me.user.email}. Connectez-vous avec l’adresse invitée
              pour accepter.
            </p>
          ) : null}
          {emailField}
          <Field
            label="Mot de passe"
            name="password"
            type="password"
            size="lg"
            autoComplete="current-password"
            autoFocus
            error={errors.password}
          />
          <Button type="submit" size="lg" disabled={join.isPending} aria-keyshortcuts="Enter">
            {join.isPending ? 'Connexion…' : 'Se connecter et rejoindre'}
            <Kbd aria-hidden>Entrée</Kbd>
          </Button>
        </form>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      title={title}
      description={description}
      organizationName={invitation.organizationName}
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          const { data, errors } = readForm(newAccountSchema, event.currentTarget)
          setErrors(errors ?? {})
          if (data) create.mutate(data)
        }}
      >
        <FormMessage>{create.error ? errorMessage(create.error) : null}</FormMessage>
        {emailField}
        <Field
          label="Votre nom"
          name="name"
          size="lg"
          autoComplete="name"
          autoFocus
          error={errors.name}
        />
        <Field
          label="Mot de passe"
          name="password"
          type="password"
          size="lg"
          autoComplete="new-password"
          hint={PASSWORD_HINT}
          error={errors.password}
        />
        <Button type="submit" size="lg" disabled={create.isPending} aria-keyshortcuts="Enter">
          {create.isPending ? 'Création du compte…' : 'Créer mon compte'}
          <Kbd aria-hidden>Entrée</Kbd>
        </Button>
      </form>
    </AuthShell>
  )
}
