import type { Readable } from 'node:stream'

export { createLocalStorage } from './local'
export { assertKey, FileTooLargeError, InvalidKeyError } from './keys'
export {
  createClamavScanner,
  noScanner,
  ScannerUnavailableError,
  type Scanner,
  type ScanResult,
} from './scanner'

/**
 * Where the files of the projects live (cahier des charges, "Stockage des
 * fichiers"): the server's disk, an S3-compatible bucket or a WebDAV share. The
 * database keeps the metadata and the key; the files stay readable without the
 * app, in a clear tree (`projets/RSW Refonte du site web/Livrables/maquette.pdf`).
 *
 * A key is a relative path with `/` between segments, each one checked by
 * `assertKey`: no `..`, no empty segment, no leading slash.
 */
export interface Storage {
  /**
   * Writes a file atomically: into a temporary file, then renamed into place, so
   * a power cut never leaves half a file under its real name. Stops with
   * `FileTooLargeError` past `maxBytes`. Returns its size and SHA-256.
   */
  write(key: string, content: Readable, options?: { maxBytes?: number }): Promise<WrittenFile>
  read(key: string): Promise<Readable>
  /** Its size, or null if nothing is stored there. */
  stat(key: string): Promise<{ size: number } | null>
  /** Moves a file, or a folder with everything under it. Creates the parents. */
  move(from: string, to: string): Promise<void>
  /** Removes a file, or a folder with everything under it. Nothing there: no error. */
  remove(key: string): Promise<void>
}

export interface WrittenFile {
  size: number
  sha256: string
}
