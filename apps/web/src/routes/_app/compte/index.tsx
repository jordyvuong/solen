import { Button } from '@repo/ui/components/button'
import { Input } from '@repo/ui/components/input'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { FormMessage } from '#components/auth-shell'
import { ProfileHero } from '#components/profile-photo'
import { SettingsRow, SettingsSection } from '#components/settings'
import { authClient } from '#lib/auth-client'
import { errorMessage, fields } from '#lib/messages'
import { meQuery } from '#lib/session'

export const Route = createFileRoute('/_app/compte/')({
  staticData: { title: 'Mon compte' },
  head: () => ({ meta: [{ title: 'Profil · Ariane' }] }),
  component: Profile,
})

function Profile() {
  const { me: initial } = Route.useRouteContext()
  const { data: me = initial } = useQuery(meQuery)
  const queryClient = useQueryClient()
  const [name, setName] = useState(initial.user.name)
  const [error, setError] = useState<string>()
  const [editing, setEditing] = useState(false)

  function cancel() {
    setName(me?.user.name ?? '')
    setError(undefined)
    setEditing(false)
  }

  // Optimistic: the new name shows everywhere at once, and rolls back on error.
  const save = useMutation({
    mutationFn: async (value: string) => {
      const { error } = await authClient.updateUser({ name: value })
      if (error) throw error
    },
    onMutate: async (value) => {
      await queryClient.cancelQueries({ queryKey: meQuery.queryKey })
      const previous = queryClient.getQueryData(meQuery.queryKey)
      queryClient.setQueryData(meQuery.queryKey, (old) =>
        old ? { ...old, user: { ...old.user, name: value } } : old,
      )
      return { previous }
    },
    onError: (_error, _value, context) => {
      if (context?.previous) queryClient.setQueryData(meQuery.queryKey, context.previous)
    },
  })

  if (!me) return null
  const changed = name.trim() !== me.user.name

  return (
    <>
      <ProfileHero me={me} />

      <SettingsSection title="Identité">
        <SettingsRow
          id="profile-name"
          title="Nom"
          description="Affiché sur vos tâches, vos commentaires et vos validations."
          control={
            editing ? (
              <form
                noValidate
                className="flex w-full items-start gap-2 sm:w-auto"
                onSubmit={(event) => {
                  event.preventDefault()
                  const parsed = fields.name.safeParse(name)
                  if (!parsed.success) {
                    setError(parsed.error.issues[0]?.message)
                    return
                  }
                  setError(undefined)
                  if (changed) save.mutate(parsed.data)
                  // Optimistic: the new name shows at once; an error reopens nothing, it shows below.
                  setEditing(false)
                }}
              >
                <div className="grid flex-1 gap-1 sm:w-64 sm:flex-none">
                  <Input
                    aria-labelledby="profile-name"
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? 'profile-name-error' : undefined}
                    autoComplete="name"
                    autoFocus
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        event.preventDefault()
                        cancel()
                      }
                    }}
                  />
                  {error ? (
                    <p id="profile-name-error" className="text-[13px] text-destructive-soft">
                      {error}
                    </p>
                  ) : null}
                </div>
                <Button type="button" variant="ghost" onClick={cancel}>
                  Annuler
                </Button>
                <Button type="submit" disabled={!changed || save.isPending}>
                  Enregistrer
                </Button>
              </form>
            ) : (
              <div className="flex items-center gap-3">
                <span className="text-sm text-foreground-2">{me.user.name}</span>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label="Modifier le nom"
                  onClick={() => {
                    setName(me.user.name)
                    save.reset()
                    setEditing(true)
                  }}
                >
                  Modifier
                </Button>
              </div>
            )
          }
        >
          {save.error ? <FormMessage>{errorMessage(save.error)}</FormMessage> : null}
        </SettingsRow>
        <SettingsRow
          title="E-mail"
          description="Pour en changer, demandez à un administrateur."
          control={<span className="text-sm text-foreground-2">{me.user.email}</span>}
        />
      </SettingsSection>
    </>
  )
}
