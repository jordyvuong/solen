import { describe, expect, it } from 'vitest'
import { appContentSecurityPolicy } from './security-headers'

describe('appContentSecurityPolicy', () => {
  it('lets scripts run from the app only, and frames only on itself', () => {
    const policy = appContentSecurityPolicy('https://projets.example.com')
    expect(policy).toContain("script-src 'self';")
    expect(policy).toContain("frame-ancestors 'self'")
    expect(policy).toContain("object-src 'self'")
    expect(policy).not.toMatch(/script-src[^;]*unsafe/)
  })

  it('names the WebSocket of the app: wss over https, ws over http', () => {
    expect(appContentSecurityPolicy('https://projets.example.com')).toContain(
      "connect-src 'self' wss://projets.example.com",
    )
    expect(appContentSecurityPolicy('http://localhost:5173')).toContain(
      "connect-src 'self' ws://localhost:5173",
    )
  })

  it('works without an address (tests without authentication)', () => {
    expect(appContentSecurityPolicy()).toContain("connect-src 'self'")
  })
})
