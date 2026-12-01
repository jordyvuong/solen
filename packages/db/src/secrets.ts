import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'

/**
 * Secrets kept in the database (the S3 secret key, a WebDAV password): AES-256-GCM,
 * with a key derived from the server's own secret (`BETTER_AUTH_SECRET`). `context`
 * (the organization and what the secret is for) is authenticated with it: a value
 * copied to another row does not decrypt. Changing `BETTER_AUTH_SECRET` makes the
 * stored secrets unreadable: they have to be typed again.
 *
 * Format: `v1:<iv>:<tag>:<ciphertext>`, each part in base64url.
 */
const VERSION = 'v1'

function keyOf(serverSecret: string) {
  return Buffer.from(
    hkdfSync('sha256', serverSecret, Buffer.alloc(0), `ariane:secrets:${VERSION}`, 32),
  )
}

export function encryptSecret(plain: string, serverSecret: string, context: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', keyOf(serverSecret), iv)
  cipher.setAAD(Buffer.from(context))
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  return [VERSION, iv, cipher.getAuthTag(), data]
    .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
    .join(':')
}

/** Throws when the value is not ours, was altered, or the server secret changed. */
export function decryptSecret(stored: string, serverSecret: string, context: string): string {
  const [version, iv, tag, data] = stored.split(':')
  if (version !== VERSION || !iv || !tag || data === undefined) {
    throw new Error('Unreadable secret')
  }
  const decipher = createDecipheriv(
    'aes-256-gcm',
    keyOf(serverSecret),
    Buffer.from(iv, 'base64url'),
  )
  decipher.setAAD(Buffer.from(context))
  decipher.setAuthTag(Buffer.from(tag, 'base64url'))
  return Buffer.concat([
    decipher.update(Buffer.from(data, 'base64url')),
    decipher.final(),
  ]).toString('utf8')
}
