import type { SignInMethod } from '@repo/core'
import type { Env } from '../env'

/**
 * Sign-in providers (Google, Microsoft, any OpenID Connect server). Each one is
 * enabled only when its credentials are set; none is required.
 */
export interface SsoConfig {
  google?: { clientId: string; clientSecret: string }
  microsoft?: { clientId: string; clientSecret: string; tenantId: string }
  oidc?: { clientId: string; clientSecret: string; discoveryUrl: string; name: string }
}

export type SsoProviderId = 'google' | 'microsoft' | 'oidc'

/** Shown on the sign-in screen, in this order (as in the mockup). */
export interface SignInProvider {
  id: SsoProviderId
  label: string
}

const MULTI_TENANT = new Set(['common', 'organizations', 'consumers'])

export function ssoFromEnv(env: Env): SsoConfig {
  const sso: SsoConfig = {}
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    sso.google = { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET }
  }
  if (env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET) {
    sso.microsoft = {
      clientId: env.MICROSOFT_CLIENT_ID,
      clientSecret: env.MICROSOFT_CLIENT_SECRET,
      tenantId: env.MICROSOFT_TENANT_ID,
    }
  }
  if (env.OIDC_CLIENT_ID && env.OIDC_CLIENT_SECRET && env.OIDC_DISCOVERY_URL) {
    sso.oidc = {
      clientId: env.OIDC_CLIENT_ID,
      clientSecret: env.OIDC_CLIENT_SECRET,
      discoveryUrl: env.OIDC_DISCOVERY_URL,
      name: env.OIDC_NAME,
    }
  }
  return sso
}

export function signInProviders(sso: SsoConfig): SignInProvider[] {
  const providers: SignInProvider[] = []
  if (sso.microsoft) providers.push({ id: 'microsoft', label: 'Continuer avec Microsoft 365' })
  if (sso.google) providers.push({ id: 'google', label: 'Continuer avec Google Workspace' })
  if (sso.oidc) providers.push({ id: 'oidc', label: sso.oidc.name })
  return providers
}

/**
 * Providers whose email addresses are trusted even without an `email_verified`
 * claim. Microsoft rarely sends one; its addresses are trusted only for a single
 * tenant, whose administrator controls them. In multi-tenant mode anyone can
 * create a tenant and claim any address, so the claim is required.
 */
export function trustedEmailProviders(sso: SsoConfig): SsoProviderId[] {
  return sso.microsoft && !MULTI_TENANT.has(sso.microsoft.tenantId) ? ['microsoft'] : []
}

export function signInMethodOf(providerId: string): SignInMethod | null {
  return providerId === 'google' || providerId === 'microsoft' || providerId === 'oidc'
    ? providerId
    : null
}
