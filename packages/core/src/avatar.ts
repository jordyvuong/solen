/**
 * Profile photos: cropped to a square and shrunk to AVATAR_SIZE px in the
 * browser, then checked here by their first bytes, not by what the browser says.
 */
export const AVATAR_SIZE = 256
export const AVATAR_MAX_BYTES = 512 * 1024

export const AVATAR_TYPES = ['image/webp', 'image/jpeg', 'image/png'] as const
export type AvatarType = (typeof AVATAR_TYPES)[number]

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  signature.every((byte, index) => bytes[offset + index] === byte)

/** The real type of an image from its signature, or null if it is not one we take. */
export function sniffAvatarType(bytes: Uint8Array): AvatarType | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  // RIFF....WEBP
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return 'image/webp'
  }
  return null
}
