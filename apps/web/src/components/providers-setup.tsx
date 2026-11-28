import { Badge } from '@repo/ui/components/badge'
import { Button } from '@repo/ui/components/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@repo/ui/components/dialog'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@repo/ui/components/input-group'
import { cn } from '@repo/ui/lib/utils'
import { Check, Copy, ExternalLink, Lock } from 'lucide-react'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { ProviderIcon } from '#components/sign-in-providers'
import type { SignInProviderId } from '#lib/session'

interface Guide {
  name: string
  hint: string
  register: { title: string; console?: { label: string; href: string }; text: ReactNode }
  /** Values to paste at the provider; the redirect URI is always last. */
  fields: (origin: string) => { label: string; value: string }[]
  env: string
  /** Explains a variable whose value is not obvious. */
  envNote?: string
}

const callback = (origin: string, id: SignInProviderId) => `${origin}/api/auth/callback/${id}`

const GUIDES: Record<SignInProviderId, Guide> = {
  google: {
    name: 'Google Workspace',
    hint: 'Comptes Google pro',
    register: {
      title: 'Créez un identifiant OAuth dans Google Cloud',
      console: {
        label: 'Ouvrir la console',
        href: 'https://console.cloud.google.com/apis/credentials',
      },
      text: 'Type « Application Web ». Collez ces deux valeurs quand Google les demande :',
    },
    fields: (origin) => [
      { label: 'Origine JavaScript autorisée', value: origin },
      { label: 'URI de redirection autorisé', value: callback(origin, 'google') },
    ],
    env: 'GOOGLE_CLIENT_ID=\nGOOGLE_CLIENT_SECRET=',
  },
  microsoft: {
    name: 'Microsoft 365',
    hint: 'Entra ID',
    register: {
      title: 'Inscrivez une application dans Microsoft Entra ID',
      console: {
        label: 'Ouvrir Entra',
        href: 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade',
      },
      text: 'Plateforme « Web ». Collez cette adresse de redirection, puis créez un secret client dans « Certificats et secrets » :',
    },
    fields: (origin) => [{ label: 'URI de redirection', value: callback(origin, 'microsoft') }],
    env: 'MICROSOFT_CLIENT_ID=\nMICROSOFT_CLIENT_SECRET=\nMICROSOFT_TENANT_ID=organizations',
    envNote:
      'MICROSOFT_TENANT_ID : « organizations » accepte tout compte professionnel ; mettez l’identifiant de votre tenant pour le seul vôtre.',
  },
  oidc: {
    name: 'Autre SSO',
    hint: 'OpenID Connect',
    register: {
      title: 'Déclarez Ariane dans votre fournisseur d’identité',
      text: 'Keycloak, Authentik, Okta… Client confidentiel, flux « authorization code ». Adresse de redirection :',
    },
    fields: (origin) => [{ label: 'URI de redirection', value: callback(origin, 'oidc') }],
    env: 'OIDC_CLIENT_ID=\nOIDC_CLIENT_SECRET=\nOIDC_DISCOVERY_URL=https://…/.well-known/openid-configuration\nOIDC_NAME=SSO de l’entreprise',
  },
}

const ORDER: SignInProviderId[] = ['google', 'microsoft', 'oidc']

/**
 * How to connect Google, Microsoft or an OpenID Connect server: pick one, then
 * three steps with the values to copy. Providers live in the server's
 * environment (ADR 0002), so the last step is a restart.
 */
export function ProvidersSetup({
  active,
  trigger,
}: {
  /** Providers already configured on the server. */
  active: SignInProviderId[]
  trigger: ReactNode
}) {
  const [selected, setSelected] = useState<SignInProviderId>(
    ORDER.find((id) => !active.includes(id)) ?? 'google',
  )
  const guide = GUIDES[selected]
  const origin = window.location.origin
  const name = useId()

  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>{trigger}</DialogTrigger>
      {/*
        Centered with margins instead of shadcn's -50% translate: the height changes
        with the provider, and an odd height put the text on a half pixel (blurry in
        Safari). grid-cols-1 is minmax(0, 1fr): long values wrap inside the dialog.
      */}
      <DialogContent className="inset-0 m-auto h-fit max-h-[calc(100dvh-2rem)] translate-x-0 translate-y-0 grid-cols-1 overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Connexion avec un compte d’entreprise</DialogTitle>
          <DialogDescription>
            Vos membres se connecteront avec le compte qu’ils utilisent déjà. Comptez 5 minutes.
          </DialogDescription>
        </DialogHeader>

        <fieldset className="grid gap-2 sm:grid-cols-3">
          <legend className="sr-only">Fournisseur</legend>
          {ORDER.map((id) => (
            <label
              key={id}
              className={cn(
                'flex cursor-pointer items-center gap-2.5 rounded-lg border bg-card px-3 py-2.5 transition-colors duration-(--duration-fast) hover:bg-secondary has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50',
                selected === id && 'border-info bg-info/10 hover:bg-info/10',
              )}
            >
              <input
                type="radio"
                name={name}
                value={id}
                checked={selected === id}
                onChange={() => setSelected(id)}
                className="sr-only"
              />
              <ProviderIcon id={id} className="size-4 flex-none" />
              <span className="grid min-w-0 leading-tight">
                <span className="truncate text-[13px] font-medium">{GUIDES[id].name}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {active.includes(id) ? 'Actif' : GUIDES[id].hint}
                </span>
              </span>
            </label>
          ))}
        </fieldset>

        {active.includes(selected) ? (
          <p className="flex items-center gap-2 text-[13px] text-foreground-2">
            <Badge variant="success">Actif</Badge>
            {guide.name} est déjà configuré sur ce serveur.
          </p>
        ) : null}

        <ol className="grid gap-5">
          <Step number={1} title={guide.register.title} aside={<ConsoleLink guide={guide} />}>
            <p className="text-[13px] text-muted-foreground">{guide.register.text}</p>
            {guide.fields(origin).map((field) => (
              <CopyField key={field.value} label={field.label} value={field.value} />
            ))}
          </Step>
          <Step number={2} title="Renseignez les identifiants sur le serveur">
            <p className="text-[13px] text-muted-foreground">
              Dans le fichier <code className="text-foreground-2">.env</code> d’Ariane, avec les
              valeurs obtenues :
            </p>
            <CodeBlock key={selected} value={guide.env} />
            {guide.envNote ? (
              <p className="text-xs text-muted-foreground">{guide.envNote}</p>
            ) : null}
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Lock aria-hidden className="size-3" />
              Le secret reste sur votre serveur : il n’est ni enregistré en base ni affiché ici.
            </p>
          </Step>
          <Step number={3} title="Redémarrez Ariane, puis testez avec votre compte">
            <p className="text-[13px] text-muted-foreground">
              Le bouton de connexion apparaît sur l’écran de connexion. Essayez-le dans une fenêtre
              privée.
            </p>
          </Step>
        </ol>

        <DialogFooter className="items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">
            Toutes les variables sont décrites dans <code>.env.example</code>.
          </p>
          <DialogClose render={<Button variant="outline" />}>Fermer</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Step({
  number,
  title,
  aside,
  children,
}: {
  number: number
  title: string
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <li className="grid grid-cols-[24px_minmax(0,1fr)] gap-x-3 gap-y-2">
      <span
        aria-hidden
        className="flex size-6 items-center justify-center rounded-full border border-input text-xs font-medium tabular-nums"
      >
        {number}
      </span>
      <div className="flex min-h-6 flex-wrap items-center justify-between gap-x-3">
        <span className="text-sm font-medium">{title}</span>
        {aside}
      </div>
      <div className="col-start-2 grid grid-cols-1 gap-2.5">{children}</div>
    </li>
  )
}

function ConsoleLink({ guide }: { guide: Guide }) {
  if (!guide.register.console) return null
  return (
    <a
      href={guide.register.console.href}
      target="_blank"
      rel="noreferrer"
      className="flex items-center gap-1 text-[13px] text-info hover:underline"
    >
      {guide.register.console.label}
      <ExternalLink aria-hidden className="size-3" />
      <span className="sr-only">(nouvel onglet)</span>
    </a>
  )
}

/** Copies a value; keyed by the value at call sites, so another provider shows "Copier" again. */
function useCopy(value: string) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  return {
    copied,
    copy: async () => {
      await navigator.clipboard.writeText(value)
      setCopied(true)
    },
  }
}

function CopyButton({
  copied,
  onCopy,
  label,
}: {
  copied: boolean
  onCopy: () => void
  label: string
}) {
  return (
    <InputGroupButton
      size="xs"
      variant={copied ? 'secondary' : 'ghost'}
      onClick={onCopy}
      aria-label={copied ? `${label} copié` : `Copier ${label}`}
    >
      <CopyLabel copied={copied} />
    </InputGroupButton>
  )
}

function CopyLabel({ copied }: { copied: boolean }) {
  return copied ? (
    <>
      <Check className="text-success" />
      Copié
    </>
  ) : (
    <>
      <Copy />
      Copier
    </>
  )
}

function CopyField({ label, value }: { label: string; value: string }) {
  const id = useId()
  const { copied, copy } = useCopy(value)
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </label>
      <InputGroup>
        <InputGroupInput
          id={id}
          readOnly
          value={value}
          onFocus={(event) => event.currentTarget.select()}
          className="font-mono text-xs md:text-xs"
        />
        <InputGroupAddon align="inline-end">
          <CopyButton copied={copied} onCopy={copy} label={label} />
        </InputGroupAddon>
      </InputGroup>
    </div>
  )
}

function CodeBlock({ value }: { value: string }) {
  const { copied, copy } = useCopy(value)
  return (
    <div className="relative rounded-lg border border-input bg-input/30">
      <pre className="py-2.5 pr-24 pl-3 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap text-foreground-2">
        {value}
      </pre>
      <Button
        size="xs"
        variant={copied ? 'secondary' : 'ghost'}
        onClick={copy}
        aria-label={copied ? 'Variables copiées' : 'Copier les variables'}
        className="absolute top-1.5 right-1.5"
      >
        <CopyLabel copied={copied} />
      </Button>
    </div>
  )
}
