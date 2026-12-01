import { describe, expect, it } from 'vitest'
import { decryptSecret, encryptSecret } from './secrets'

const SERVER = 'a-server-secret-of-at-least-32-characters'

describe('secrets', () => {
  it('encrypts and decrypts, with a different value each time', () => {
    const a = encryptSecret('s3-secret-key', SERVER, 'org-1:storage')
    const b = encryptSecret('s3-secret-key', SERVER, 'org-1:storage')
    expect(a).not.toBe(b)
    expect(a).not.toContain('s3-secret-key')
    expect(decryptSecret(a, SERVER, 'org-1:storage')).toBe('s3-secret-key')
  })

  it('refuses another organization, another server secret or an altered value', () => {
    const stored = encryptSecret('pw', SERVER, 'org-1:storage')
    expect(() => decryptSecret(stored, SERVER, 'org-2:storage')).toThrow()
    expect(() =>
      decryptSecret(stored, 'another-server-secret-of-32-characters!', 'org-1:storage'),
    ).toThrow()
    expect(() => decryptSecret(stored.slice(0, -2) + 'AA', SERVER, 'org-1:storage')).toThrow()
    expect(() => decryptSecret('not a secret', SERVER, 'org-1:storage')).toThrow()
  })
})
