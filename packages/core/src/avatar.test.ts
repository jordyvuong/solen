import { describe, expect, it } from 'vitest'
import { sniffAvatarType } from './avatar'

const bytes = (...values: number[]) => new Uint8Array(values)
/** ASCII text as bytes (core has no TextEncoder: no DOM, no Node). */
const ascii = (text: string) => new Uint8Array([...text].map((char) => char.charCodeAt(0)))

describe('profile photo type', () => {
  it('reads PNG, JPEG and WebP from their first bytes', () => {
    expect(sniffAvatarType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe(
      'image/png',
    )
    expect(sniffAvatarType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg')
    expect(sniffAvatarType(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50))).toBe(
      'image/webp',
    )
  })

  it('refuses anything else, whatever its name or announced type', () => {
    // An SVG can carry scripts: never taken.
    expect(sniffAvatarType(ascii('<svg xmlns="http://www.w3.org/2000/svg">'))).toBeNull()
    expect(sniffAvatarType(ascii('GIF89a'))).toBeNull()
    expect(
      sniffAvatarType(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x41, 0x56, 0x49, 0x20)),
    ).toBeNull()
    expect(sniffAvatarType(bytes())).toBeNull()
  })
})
