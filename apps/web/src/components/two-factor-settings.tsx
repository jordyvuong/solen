import { Badge } from '@repo/ui/components/badge'
import { Button } from '@repo/ui/components/button'
import { CodeField } from '@repo/ui/components/code-field'
import { TextField } from '@repo/ui/components/text-field'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { z } from 'zod'
import { FormMessage } from '#components/auth-shell'
import { QrCode } from '#components/qr-code'
import { SettingsRow } from '#components/settings'
import { authClient } from '#lib/auth-client'
import { readForm, type FieldErrors } from '#lib/form'
import { errorMessage, fields } from '#lib/messages'
import { meQuery, type Me } from '#lib/session'

type Step =
  | { kind: 'idle' }
  | { kind: 'password'; intent: 'enable' | 'disable' | 'codes' }
  | { kind: 'scan'; totpURI: string; backupCodes: string[] }
  | { kind: 'codes'; backupCodes: string[] }

const passwordSchema = z.object({ password: fields.currentPassword })
const codeSchema = z.object({
  code: z
    .string()
    .transform((value) => value.replace(/\s/g, ''))
    .pipe(z.string().regex(/^\d{6}$/, 'Saisissez les 6 chiffres affichés par l’application.')),
})

const INTENT_LABELS = {
  enable: { title: 'Confirmez votre mot de passe pour continuer.', submit: 'Continuer' },
  disable: { title: 'Confirmez votre mot de passe pour désactiver.', submit: 'Désactiver' },
  codes: {
    title: 'Confirmez votre mot de passe : les anciens codes ne marcheront plus.',
    submit: 'Générer de nouveaux codes',
  },
} as const

/** "JBSWY3DP…" → "JBSW Y3DP …", easier to type into an app. */
function secretFrom(totpURI: string) {
  const secret = new URL(totpURI).searchParams.get('secret') ?? ''
  return secret.replace(/(.{4})/g, '$1 ').trim()
}

/** Two-factor authentication as a settings row; each step opens under it. */
export function TwoFactorSettings({ security }: { security: Me['security'] }) {
  const queryClient = useQueryClient()
  const [step, setStep] = useState<Step>({ kind: 'idle' })
  const [errors, setErrors] = useState<FieldErrors>({})
  const scanFormRef = useRef<HTMLFormElement>(null)
  // Bumped on a wrong code: the field remounts empty and focused for the next try.
  const [attempt, setAttempt] = useState(0)

  const withPassword = useMutation({
    mutationFn: async ({
      intent,
      password,
    }: {
      intent: 'enable' | 'disable' | 'codes'
      password: string
    }): Promise<Step> => {
      if (intent === 'enable') {
        const { data, error } = await authClient.twoFactor.enable({ password })
        if (error) throw error
        if (data.method !== 'totp') throw new Error('unexpected two-factor method')
        return { kind: 'scan', totpURI: data.totpURI, backupCodes: data.backupCodes }
      }
      if (intent === 'codes') {
        const { data, error } = await authClient.twoFactor.generateBackupCodes({ password })
        if (error) throw error
        return { kind: 'codes', backupCodes: data.backupCodes }
      }
      const { error } = await authClient.twoFactor.disable({ password })
      if (error) throw error
      return { kind: 'idle' }
    },
    onSuccess: async (next) => {
      setStep(next)
      await queryClient.invalidateQueries({ queryKey: meQuery.queryKey })
    },
  })

  const confirm = useMutation({
    mutationFn: async ({ code }: { code: string; backupCodes: string[] }) => {
      const { error } = await authClient.twoFactor.verifyTotp({ code })
      if (error) throw error
    },
    onError: () => setAttempt((value) => value + 1),
    onSuccess: async (_, { backupCodes }) => {
      setStep({ kind: 'codes', backupCodes })
      await queryClient.invalidateQueries({ queryKey: meQuery.queryKey })
    },
  })

  function start(intent: 'enable' | 'disable' | 'codes') {
    withPassword.reset()
    setErrors({})
    setStep({ kind: 'password', intent })
  }

  const title = (
    <span className="flex items-center gap-2">
      Double authentification
      {security.twoFactorEnabled ? (
        <Badge variant="success">Activée</Badge>
      ) : (
        <Badge variant="secondary">Désactivée</Badge>
      )}
    </span>
  )

  if (!security.hasPassword) {
    return (
      <SettingsRow
        title={title}
        description="Vous vous connectez par le compte de votre entreprise : la double authentification est gérée par votre fournisseur."
      />
    )
  }

  const control =
    step.kind !== 'idle' ? null : security.twoFactorEnabled ? (
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => start('codes')}>
          Nouveaux codes de secours
        </Button>
        {security.twoFactorRequired ? null : (
          <Button variant="destructive" size="sm" onClick={() => start('disable')}>
            Désactiver
          </Button>
        )}
      </div>
    ) : (
      <Button size="sm" onClick={() => start('enable')}>
        Activer
      </Button>
    )

  return (
    <SettingsRow
      title={title}
      description={
        security.twoFactorEnabled && security.twoFactorRequired
          ? 'Un code de votre téléphone est demandé après le mot de passe. Exigée par votre organisation.'
          : 'Un code de votre téléphone est demandé après le mot de passe.'
      }
      control={control}
    >
      {step.kind === 'password' ? (
        <form
          noValidate
          className="grid max-w-sm gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            const { data, errors } = readForm(passwordSchema, event.currentTarget)
            setErrors(errors ?? {})
            if (data) withPassword.mutate({ intent: step.intent, password: data.password })
          }}
        >
          <p className="text-[13px] text-foreground-2">{INTENT_LABELS[step.intent].title}</p>
          <FormMessage>{withPassword.error ? errorMessage(withPassword.error) : null}</FormMessage>
          <TextField
            label="Mot de passe"
            name="password"
            type="password"
            autoComplete="current-password"
            autoFocus
            error={errors.password}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              variant={step.intent === 'disable' ? 'destructive' : 'default'}
              disabled={withPassword.isPending}
            >
              {withPassword.isPending ? 'Vérification…' : INTENT_LABELS[step.intent].submit}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setStep({ kind: 'idle' })}>
              Annuler
            </Button>
          </div>
        </form>
      ) : step.kind === 'scan' ? (
        <form
          ref={scanFormRef}
          noValidate
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault()
            const { data, errors } = readForm(codeSchema, event.currentTarget)
            setErrors(errors ?? {})
            if (data) confirm.mutate({ code: data.code, backupCodes: step.backupCodes })
          }}
        >
          <ol className="grid list-decimal gap-1 pl-5 text-[13px] text-foreground-2">
            <li>
              Ouvrez votre application d’authentification (Google Authenticator, Microsoft
              Authenticator, 1Password…).
            </li>
            <li>Scannez ce QR code, ou saisissez la clé à la main.</li>
            <li>Saisissez le code à 6 chiffres qu’elle affiche.</li>
          </ol>
          <div className="flex flex-wrap items-center gap-5">
            <QrCode value={step.totpURI} label="QR code à scanner avec votre application" />
            <div className="grid min-w-0 gap-1">
              <p className="text-[13px] text-muted-foreground">Clé</p>
              <code className="text-[13px] break-all tabular-nums select-all">
                {secretFrom(step.totpURI)}
              </code>
            </div>
          </div>
          <FormMessage>{confirm.error ? errorMessage(confirm.error) : null}</FormMessage>
          <CodeField
            key={attempt}
            label="Code affiché"
            name="code"
            autoFocus
            onComplete={() => scanFormRef.current?.requestSubmit()}
            error={errors.code}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={confirm.isPending}>
              {confirm.isPending ? 'Vérification…' : 'Activer'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setStep({ kind: 'idle' })}>
              Annuler
            </Button>
          </div>
        </form>
      ) : step.kind === 'codes' ? (
        <BackupCodes codes={step.backupCodes} onDone={() => setStep({ kind: 'idle' })} />
      ) : null}
    </SettingsRow>
  )
}

function BackupCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [copied, setCopied] = useState(false)
  const text = codes.join('\n')

  return (
    <div className="grid gap-4">
      <FormMessage tone="success">
        Conservez ces codes en lieu sûr (gestionnaire de mots de passe, papier). Chacun permet une
        connexion si vous n’avez plus votre téléphone. Ils ne seront plus affichés.
      </FormMessage>
      <ul
        aria-label="Codes de secours"
        className="grid grid-cols-2 gap-x-6 gap-y-1.5 font-mono text-[13px] tabular-nums sm:max-w-sm"
      >
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          onClick={async () => {
            await navigator.clipboard.writeText(text)
            setCopied(true)
          }}
        >
          {copied ? 'Copiés' : 'Copier'}
        </Button>
        <Button
          variant="outline"
          nativeButton={false}
          render={
            <a
              href={`data:text/plain;charset=utf-8,${encodeURIComponent(`Codes de secours Ariane\n\n${text}\n`)}`}
              download="ariane-codes-de-secours.txt"
            />
          }
        >
          Télécharger
        </Button>
        <Button onClick={onDone}>J’ai conservé mes codes</Button>
      </div>
    </div>
  )
}
