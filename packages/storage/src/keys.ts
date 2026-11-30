/** Errors and key checks shared by every driver. */

export class FileTooLargeError extends Error {
  constructor(readonly maxBytes: number) {
    super(`File larger than ${maxBytes} bytes`)
    this.name = 'FileTooLargeError'
  }
}

/** Nothing is stored under this key. Every driver raises it from `read`. */
export class StorageNotFoundError extends Error {
  constructor(key: string) {
    super(`Nothing stored at ${JSON.stringify(key)}`)
    this.name = 'StorageNotFoundError'
  }
}

export class InvalidKeyError extends Error {
  constructor(key: string) {
    super(`Invalid storage key: ${JSON.stringify(key)}`)
    this.name = 'InvalidKeyError'
  }
}

/** Refuses a key that could leave the storage root or name nothing. */
export function assertKey(key: string): string[] {
  const segments = key.split('/')
  if (
    key.length === 0 ||
    // Under the 4096 bytes Linux allows for a whole path, with room for the root.
    new TextEncoder().encode(key).length > 3500 ||
    segments.some(
      (segment) =>
        segment === '' ||
        segment === '.' ||
        segment === '..' ||
        segment.includes('\\') ||
        // Control characters, NUL included.
        // eslint-disable-next-line no-control-regex
        /[\u0000-\u001f\u007f]/.test(segment),
    )
  ) {
    throw new InvalidKeyError(key)
  }
  return segments
}
