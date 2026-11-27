import { Badge } from '@repo/ui/components/badge'
import { Button } from '@repo/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card'
import { Field } from '@repo/ui/components/field'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { z } from 'zod'
import { FormMessage } from '#components/auth-shell'
import { QrCode } from '#components/qr-code'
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

export function TwoFactorSettings({ security }: { security: Me['security'] }) {
  const queryClient = useQueryClient()
  const [step, setStep] = useState<Step>({ kind: 'idle' })
  const [errors, setErrors] = useState<FieldErrors>({})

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

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle>Double authentification</CardTitle>
          <CardDescription>
            Un code de votre téléphone est demandé après le mot de passe.
          </CardDescription>
        </div>
        {security.twoFactorEnabled ? (
          <Badge tone="success">Activée</Badge>
        ) : (
          <Badge tone="neutral">Désactivée</Badge>
        )}
      </CardHeader>
      <CardContent className="grid gap-4">
        {!security.hasPassword ? (
          <p className="text-[13px] text-muted-foreground">
            Vous vous connectez par le compte de votre entreprise : la double authentification est
            gérée par votre fournisseur.
          </p>
        ) : step.kind === 'password' ? (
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
            <FormMessage>
              {withPassword.error ? errorMessage(withPassword.error) : null}
            </FormMessage>
            <Field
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
                variant={step.intent === 'disable' ? 'destructive-outline' : 'default'}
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
            <Field
              label="Code affiché"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              placeholder="123456"
              className="max-w-48 [&_input]:tracking-[0.2em] [&_input]:tabular-nums"
              autoFocus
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
        ) : security.twoFactorEnabled ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => start('codes')}>
              Nouveaux codes de secours
            </Button>
            {security.twoFactorRequired ? (
              <p className="self-center text-[13px] text-muted-foreground">
                Exigée par votre organisation.
              </p>
            ) : (
              <Button variant="destructive-outline" onClick={() => start('disable')}>
                Désactiver
              </Button>
            )}
          </div>
        ) : (
          <div>
            <Button onClick={() => start('enable')}>Activer la double authentification</Button>
          </div>
        )}
      </CardContent>
    </Card>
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
        className="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-[10px] border bg-background p-4 font-mono text-[13px] tabular-nums sm:max-w-sm"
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
        <Button variant="outline" asChild>
          <a
            href={`data:text/plain;charset=utf-8,${encodeURIComponent(`Codes de secours Ariane\n\n${text}\n`)}`}
            download="ariane-codes-de-secours.txt"
          >
            Télécharger
          </a>
        </Button>
        <Button onClick={onDone}>J’ai conservé mes codes</Button>
      </div>
    </div>
  )
}
