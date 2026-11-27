import { Badge } from '@repo/ui/components/badge'
import { Button } from '@repo/ui/components/button'
import { Checkbox } from '@repo/ui/components/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { Field } from '@repo/ui/components/field'
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { z } from 'zod'
import { FormMessage } from '#components/auth-shell'
import { MonitorIcon, PhoneIcon } from '#components/icons'
import { SettingsHeader, SettingsRow, SettingsSection } from '#components/settings'
import { TwoFactorSettings } from '#components/two-factor-settings'
import { authClient } from '#lib/auth-client'
import { readForm, type FieldErrors } from '#lib/form'
import { errorMessage, fields, PASSWORD_HINT } from '#lib/messages'
import { meQuery } from '#lib/session'

export const Route = createFileRoute('/_app/compte/securite')({
  staticData: { title: 'Mon compte' },
  head: () => ({ meta: [{ title: 'Connexion et sécurité · Ariane' }] }),
  component: Security,
})

const sessionsQuery = queryOptions({
  queryKey: ['sessions'],
  queryFn: async () => {
    const [list, current] = await Promise.all([authClient.listSessions(), authClient.getSession()])
    if (list.error) throw list.error
    return { sessions: list.data, currentToken: current.data?.session.token ?? null }
  },
})

function Security() {
  const { me: initial } = Route.useRouteContext()
  // Live copy: enabling two-factor authentication updates it.
  const { data: me = initial } = useQuery(meQuery)
  if (!me) return null

  return (
    <>
      <SettingsHeader
        title="Connexion et sécurité"
        description="Comment vous vous connectez, et où vous êtes connecté."
      />
      {me.security.twoFactorSetupRequired ? (
        <FormMessage>
          {me.organization?.name ?? 'Votre organisation'} exige la double authentification.
          Activez-la pour accéder à Ariane.
        </FormMessage>
      ) : null}
      <SettingsSection title="Connexion">
        <TwoFactorSettings security={me.security} />
        {me.security.hasPassword ? <PasswordRow /> : null}
      </SettingsSection>
      <ActiveSessions />
    </>
  )
}

const passwordSchema = z
  .object({
    currentPassword: fields.currentPassword,
    newPassword: fields.newPassword,
    confirmation: z.string(),
    revokeOtherSessions: z
      .literal('on')
      .optional()
      .transform((value) => value === 'on'),
  })
  .refine((value) => value.newPassword === value.confirmation, {
    path: ['confirmation'],
    message: 'Les deux mots de passe ne correspondent pas.',
  })

function PasswordRow() {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [errors, setErrors] = useState<FieldErrors>({})
  const change = useMutation({
    mutationFn: async (input: z.infer<typeof passwordSchema>) => {
      const { error } = await authClient.changePassword({
        currentPassword: input.currentPassword,
        newPassword: input.newPassword,
        revokeOtherSessions: input.revokeOtherSessions,
      })
      if (error) throw error
    },
    onSuccess: async () => {
      setOpen(false)
      await queryClient.invalidateQueries({ queryKey: sessionsQuery.queryKey })
    },
  })

  return (
    <SettingsRow
      title="Mot de passe"
      description={
        change.isSuccess ? 'Mot de passe modifié.' : 'Changez-le si vous pensez qu’il a pu être vu.'
      }
      control={
        <Dialog
          open={open}
          onOpenChange={(next) => {
            setOpen(next)
            setErrors({})
            change.reset()
          }}
        >
          <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
            Changer
          </Button>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Changer le mot de passe</DialogTitle>
              <DialogDescription>{PASSWORD_HINT}</DialogDescription>
            </DialogHeader>
            <form
              noValidate
              className="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault()
                const { data, errors } = readForm(passwordSchema, event.currentTarget)
                setErrors(errors ?? {})
                if (data) change.mutate(data)
              }}
            >
              <FormMessage>{change.error ? errorMessage(change.error) : null}</FormMessage>
              <Field
                label="Mot de passe actuel"
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                autoFocus
                error={errors.currentPassword}
              />
              <Field
                label="Nouveau mot de passe"
                name="newPassword"
                type="password"
                autoComplete="new-password"
                error={errors.newPassword}
              />
              <Field
                label="Confirmation"
                name="confirmation"
                type="password"
                autoComplete="new-password"
                error={errors.confirmation}
              />
              <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-foreground-2">
                <Checkbox name="revokeOtherSessions" defaultChecked />
                Déconnecter mes autres appareils
              </label>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                  Annuler
                </Button>
                <Button type="submit" disabled={change.isPending}>
                  {change.isPending ? 'Enregistrement…' : 'Changer le mot de passe'}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      }
    />
  )
}

/** "Chrome sur macOS" from a user agent; good enough to recognize one's devices. */
function describeDevice(userAgent: string | null | undefined) {
  const ua = userAgent ?? ''
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Navigateur'
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Mac OS X/.test(ua)
          ? 'macOS'
          : /Windows/.test(ua)
            ? 'Windows'
            : /Linux/.test(ua)
              ? 'Linux'
              : null
  return {
    label: os ? `${browser} sur ${os}` : browser,
    mobile: /iPhone|Android.*Mobile/.test(ua),
  }
}

const relative = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' })

function lastActive(date: Date) {
  const minutes = Math.round((Date.now() - date.getTime()) / 60_000)
  if (minutes < 2) return 'active maintenant'
  if (minutes < 60) return `active ${relative.format(-minutes, 'minute')}`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `active ${relative.format(-hours, 'hour')}`
  return `active ${relative.format(-Math.round(hours / 24), 'day')}`
}

function ActiveSessions() {
  const queryClient = useQueryClient()
  const { data } = useQuery(sessionsQuery)

  // Optimistic: the device leaves the list at once, and comes back on error.
  const revoke = useMutation({
    mutationFn: async (token: string) => {
      const { error } = await authClient.revokeSession({ token })
      if (error) throw error
    },
    onMutate: async (token) => {
      await queryClient.cancelQueries({ queryKey: sessionsQuery.queryKey })
      const previous = queryClient.getQueryData(sessionsQuery.queryKey)
      queryClient.setQueryData(sessionsQuery.queryKey, (old) =>
        old ? { ...old, sessions: old.sessions.filter((s) => s.token !== token) } : old,
      )
      return { previous }
    },
    onError: (_error, _token, context) => {
      if (context?.previous) queryClient.setQueryData(sessionsQuery.queryKey, context.previous)
    },
  })

  if (!data) return null
  const sessions = [...data.sessions].sort((a, b) =>
    a.token === data.currentToken ? -1 : b.token === data.currentToken ? 1 : 0,
  )

  return (
    <SettingsSection
      title="Sessions actives"
      after={revoke.error ? <FormMessage>{errorMessage(revoke.error)}</FormMessage> : null}
    >
      {sessions.map((session) => {
        const device = describeDevice(session.userAgent)
        const current = session.token === data.currentToken
        return (
          <SettingsRow
            key={session.id}
            icon={device.mobile ? <PhoneIcon /> : <MonitorIcon />}
            title={
              <span className="flex flex-wrap items-center gap-2">
                {device.label}
                {current ? (
                  <Badge tone="success" dot={false}>
                    Cet appareil
                  </Badge>
                ) : null}
              </span>
            }
            description={
              <span className="num">
                {current ? 'active maintenant' : lastActive(new Date(session.updatedAt))}
              </span>
            }
            control={
              current ? null : (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => revoke.mutate(session.token)}
                  aria-label={`Déconnecter ${device.label}`}
                >
                  Déconnecter
                </Button>
              )
            }
          />
        )
      })}
    </SettingsSection>
  )
}
