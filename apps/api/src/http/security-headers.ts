import type { RequestHandler } from 'express'

/**
 * The Content-Security-Policy of Ariane's own pages (the interface, served by the
 * API). Files have a stricter one of their own (`serve()` in routes/files.ts), which
 * replaces this one on their responses.
 *
 * - Scripts only from the app itself: nothing inline, no CDN.
 * - Styles may be inline: React, motion, Sonner and Base UI set `style` attributes.
 * - Images: the app, `data:` and `blob:` (profile photo crop), and any https host:
 *   Google and SSO providers hand out their own avatar URLs.
 * - Frames and objects: the app only (the PDF preview is an iframe on a file of the app).
 * - The WebSocket is named: `'self'` does not cover it in every browser.
 */
export function appContentSecurityPolicy(appUrl?: string) {
  const connect = ["'self'"]
  if (appUrl) {
    const { protocol, host } = new URL(appUrl)
    connect.push(`${protocol === 'https:' ? 'wss' : 'ws'}://${host}`)
  }
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
    "object-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "frame-src 'self'",
    `connect-src ${connect.join(' ')}`,
  ].join('; ')
}

/**
 * Security headers on every response, set by the API itself so they protect an
 * installation behind any reverse proxy (Caddy, Apache, Nginx).
 *
 * Mount it before everything else. A route that needs its own policy (the files)
 * sets the header again with `res.set`, which replaces this one.
 */
export function securityHeaders(appUrl?: string): RequestHandler {
  const csp = appContentSecurityPolicy(appUrl)
  // Only over https: on http the header is ignored, and in development it would be a trap.
  const https = appUrl ? new URL(appUrl).protocol === 'https:' : false
  return (_req, res, next) => {
    res.set({
      'Content-Security-Policy': csp,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
      'Cross-Origin-Opener-Policy': 'same-origin',
      ...(https && { 'Strict-Transport-Security': 'max-age=31536000' }),
    })
    next()
  }
}
