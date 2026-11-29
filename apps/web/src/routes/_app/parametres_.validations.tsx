import { Switch } from '@repo/ui/components/switch'
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { toast } from 'sonner'
import { SettingsHeader, SettingsLayout, SettingsRow, SettingsSection } from '#components/settings'
import { api } from '#lib/api'
import { errorMessage } from '#lib/messages'
import { PROJECTS_KEY } from '#lib/projects'

interface ValidationSettings {
  launchApproval: boolean
}

const validationsQuery = queryOptions({
  queryKey: ['organization', 'validations'],
  queryFn: () => api<ValidationSettings>('/organization/validations'),
})

export const Route = createFileRoute('/_app/parametres_/validations')({
  staticData: { title: 'Paramètres' },
  beforeLoad: ({ context }) => {
    if (context.me.role !== 'admin') throw redirect({ to: '/' })
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(validationsQuery),
  head: () => ({ meta: [{ title: 'Validations · Paramètres · Ariane' }] }),
  component: ValidationsSettings,
})

/**
 * Validation rules of the organization (ADR 0004; cahier des charges: "les
 * validations suivent des règles configurables par l'administrateur").
 */
function ValidationsSettings() {
  const { me } = Route.useRouteContext()
  const queryClient = useQueryClient()
  const { data: settings } = useQuery(validationsQuery)

  // Optimistic: the switch moves at once and rolls back on error.
  const save = useMutation({
    mutationFn: (changes: Partial<ValidationSettings>) =>
      api<ValidationSettings>('/organization/validations', { method: 'PATCH', body: changes }),
    onMutate: async (changes) => {
      await queryClient.cancelQueries({ queryKey: validationsQuery.queryKey })
      const previous = queryClient.getQueryData(validationsQuery.queryKey)
      if (previous) queryClient.setQueryData(validationsQuery.queryKey, { ...previous, ...changes })
      return { previous }
    },
    onError: (error, _changes, context) => {
      if (context?.previous) queryClient.setQueryData(validationsQuery.queryKey, context.previous)
      toast.error(errorMessage(error))
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: validationsQuery.queryKey })
      // Project pages show "Démarrer" or "Demander le lancement" from this setting.
      await queryClient.invalidateQueries({ queryKey: PROJECTS_KEY })
    },
  })

  return (
    <SettingsLayout me={me}>
      <SettingsHeader
        title="Validations"
        description="Qui approuve quoi dans les projets de l’organisation. Les phases se valident toujours sur preuve, par leurs valideurs."
      />
      <SettingsSection title="Projets">
        <SettingsRow
          id="launch-approval"
          title="Faire approuver le lancement des projets par la direction"
          description="Sinon, le chef de projet démarre son projet dès qu’il est prêt. Une personne de la direction ou un administrateur suffit à approuver."
          control={
            <Switch
              aria-labelledby="launch-approval"
              checked={settings?.launchApproval ?? false}
              onCheckedChange={(launchApproval) => save.mutate({ launchApproval })}
            />
          }
        />
      </SettingsSection>
    </SettingsLayout>
  )
}
