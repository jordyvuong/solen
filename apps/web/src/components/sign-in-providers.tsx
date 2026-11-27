import type { SignInProviderId } from '#lib/session'

const ICONS: Record<SignInProviderId, string> = {
  microsoft:
    'M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm2 3v5h5V6zm7 0v5h5V6zm-7 7v5h5v-5zm7 0v5h5v-5z',
  google: 'M7 19a5 5 0 0 1-.9-9.9A6.5 6.5 0 0 1 18.6 8 5.5 5.5 0 0 1 17.5 19z',
  oidc: 'M7 14a5 5 0 1 1 4.6-7H22v4h-2v3h-3v-3h-5.4A5 5 0 0 1 7 14zm0-3a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
}

/** Google, Microsoft and company SSO buttons, as configured on the server. */
export function SignInProviders({
  providers,
  pending,
  onSelect,
}: {
  providers: { id: SignInProviderId; label: string }[]
  pending: SignInProviderId | null
  onSelect: (id: SignInProviderId) => void
}) {
  if (providers.length === 0) return null
  return (
    <>
      <div className="flex flex-col gap-2.5">
        {providers.map((provider) => (
          <button
            key={provider.id}
            type="button"
            disabled={pending !== null}
            onClick={() => onSelect(provider.id)}
            className="flex h-[42px] w-full items-center justify-center gap-2.5 rounded-[10px] border border-input bg-card text-sm font-medium transition-colors hover:bg-secondary disabled:opacity-60"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
              className="flex-none"
            >
              <path fillRule="evenodd" d={ICONS[provider.id]} />
            </svg>
            {pending === provider.id ? 'Redirection…' : provider.label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden="true">
        <span className="h-px flex-1 bg-border" />
        ou
        <span className="h-px flex-1 bg-border" />
      </div>
    </>
  )
}
