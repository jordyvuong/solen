import { Button } from '@repo/ui/components/button'
import { Checkbox } from '@repo/ui/components/checkbox'
import { CodeField } from '@repo/ui/components/code-field'
import { TextField } from '@repo/ui/components/text-field'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { z } from 'zod'
import { AuthShell, authLinkClass, FormMessage } from '#components/auth-shell'
import { authClient } from '#lib/auth-client'
import { readForm, type FieldErrors } from '#lib/form'
import { errorMessage } from '#lib/messages'
import { meQuery, safeRedirect } from '#lib/session'

// Reached after a correct password on an account with two-factor authentication.
export const Route = createFileRoute('/_auth/verification')({
  validateSearch: z.object({ redirect: z.string().optional() }),
  head: () => ({ meta: [{ title: 'Vérification · Ariane' }] }),
  component: TwoFactor,
})

const codeSchema = z.object({
  code: z
    .string()
    .transform((value) => value.replace(/\s/g, ''))
    .pipe(z.string().regex(/^\d{6}$/, 'Saisissez les 6 chiffres affichés par votre application.')),
  trustDevice: z
    .literal('on')
    .optional()
    .transform((value) => value === 'on'),
})

const backupSchema = z.object({
  code: z.string().trim().min(1, 'Saisissez un de vos codes de secours.'),
  trustDevice: codeSchema.shape.trustDevice,
})

/** Errors after which a new code will not help: the user must sign in again. */
const RESTART = new Set(['INVALID_TWO_FACTOR_COOKIE', 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE'])

function TwoFactor() {
  const { redirect } = Route.useSearch()
  const { instance } = Route.useRouteContext()
  const router = useRouter()
  const queryClient = useQueryClient()
  const [backup, setBackup] = useState(false)
  const [errors, setErrors] = useState<FieldErrors>({})
  const formRef = useRef<HTMLFormElement>(null)
  // Bumped on a wrong code: the field remounts empty and focused for the next try.
  const [attempt, setAttempt] = useState(0)

  const verify = useMutation({
    mutationFn: async (input: { code: string; trustDevice: boolean; backup: boolean }) => {
      const { error } = input.backup
        ? await authClient.twoFactor.verifyBackupCode(input)
        : await authClient.twoFactor.verifyTotp(input)
      if (error) throw error
    },
    onError: () => setAttempt((value) => value + 1),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: meQuery.queryKey })
      await router.navigate({ href: safeRedirect(redirect) })
    },
  })

  const code = verify.error && 'code' in verify.error ? String(verify.error.code) : null
  const mustRestart = code !== null && RESTART.has(code)

  return (
    <AuthShell
      title="Vérification en deux étapes"
      description={
        backup
          ? 'Saisissez un de vos codes de secours. Chaque code ne sert qu’une fois.'
          : 'Saisissez le code à 6 chiffres affiché par votre application d’authentification.'
      }
      organizationName={instance.organizationName}
      footer={
        <Link to="/connexion" search={{ redirect }} className={authLinkClass}>
          Retour à la connexion
        </Link>
      }
    >
      <form
        ref={formRef}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          const { data, errors } = readForm(backup ? backupSchema : codeSchema, event.currentTarget)
          setErrors(errors ?? {})
          if (data) verify.mutate({ ...data, backup })
        }}
      >
        <FormMessage>{verify.error ? errorMessage(verify.error) : null}</FormMessage>
        {mustRestart ? (
          <Button
            size="lg"
            nativeButton={false}
            render={<Link to="/connexion" search={{ redirect }} />}
          >
            Se reconnecter
          </Button>
        ) : (
          <>
            {backup ? (
              <TextField
                key="backup"
                label="Code de secours"
                name="code"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                autoFocus
                error={errors.code}
              />
            ) : (
              <CodeField
                key={`totp-${attempt}`}
                label="Code de vérification"
                centered
                name="code"
                autoFocus
                onComplete={() => formRef.current?.requestSubmit()}
                error={errors.code}
              />
            )}
            <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-foreground-2">
              <Checkbox name="trustDevice" />
              Ne plus demander de code sur cet appareil pendant 30 jours
            </label>
            <Button type="submit" size="lg" disabled={verify.isPending}>
              {verify.isPending ? 'Vérification…' : 'Vérifier'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="lg"
              onClick={() => {
                setBackup(!backup)
                setErrors({})
                verify.reset()
              }}
            >
              {backup ? 'Utiliser le code de l’application' : 'Utiliser un code de secours'}
            </Button>
          </>
        )}
      </form>
    </AuthShell>
  )
}
