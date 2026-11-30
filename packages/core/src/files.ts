/**
 * Project files (cahier des charges, module 6 "Fichiers", and "Stockage des
 * fichiers"). Pure functions: names, the readable tree on the storage, rights.
 */
import type { OrgRole, ProjectRole } from './roles'

/** Default limit per file; the host changes it with FILE_MAX_MB. */
export const DEFAULT_FILE_MAX_MB = 500

export const FOLDER_KINDS = [
  'spec',
  'deliverables',
  'invoices',
  'minutes',
  'tasks',
  'proofs',
] as const
export type FolderKind = (typeof FOLDER_KINDS)[number]

/** The folders every project starts with. Guests see Livrables only. */
export const DEFAULT_FOLDERS: readonly { kind: FolderKind; name: string }[] = [
  { kind: 'spec', name: 'Cahier des charges' },
  { kind: 'deliverables', name: 'Livrables' },
  { kind: 'invoices', name: 'Factures' },
  { kind: 'minutes', name: 'Comptes rendus' },
]

/**
 * Files dropped in a task go to "Tâches/<RSW-12 Titre>", created when first
 * needed (not a default folder, but kept out of the trash like one).
 */
export const TASKS_FOLDER = { kind: 'tasks' as const, name: 'Tâches' }

/** Files dropped as the proof of a criterion: "Preuves/<phase>", made when first needed. */
export const PROOFS_FOLDER = { kind: 'proofs' as const, name: 'Preuves' }

/** "RSW-12 Maquette accueil", short enough for a folder name. */
export function taskFolderName(key: string, title: string) {
  const name = cleanFileName(`${key} ${title}`) ?? key
  return name.length > 60 ? name.slice(0, 60).trimEnd() : name
}

export const FILE_NAME_MAX = 180
/** Disks count bytes, not characters: 255 at most per name, with room for a version number. */
export const FILE_NAME_MAX_BYTES = 200
/** Folders inside folders: deep enough, and every path stays under the disks' limits. */
export const MAX_FOLDER_DEPTH = 12

// Characters refused by Windows, macOS or the storage keys: replaced by "-".
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[/\\:*?"<>|\u0000-\u001f\u007f]/g
// Invisible characters that disguise a name: right-to-left override turns
// "facture\u202Efdp.exe" into "factureexe.pdf" on screen. Removed.
const INVISIBLE = /[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i

/**
 * A name that is safe on every disk and NAS, or null if nothing is left: the
 * forbidden characters become "-", leading dots go (they would hide the file and
 * clash with Ariane's own ".versions"), trailing dots and spaces too (Windows),
 * and a long name is cut, keeping its extension.
 */
export function cleanFileName(input: string): string | null {
  let name = input
    .normalize('NFC')
    .replace(INVISIBLE, '')
    .replace(FORBIDDEN, '-')
    .replace(/\s+/g, ' ')
    .trim()
  name = name
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '')
    .trim()
  if (!name) return null
  if (WINDOWS_RESERVED.test(name)) name = `_${name}`
  if (name.length > FILE_NAME_MAX || byteLength(name) > FILE_NAME_MAX_BYTES) {
    const dot = name.lastIndexOf('.')
    const extension = dot > 0 && name.length - dot <= 12 ? name.slice(dot) : ''
    let stem = name
      .slice(0, name.length - extension.length)
      .slice(0, FILE_NAME_MAX - extension.length)
    // Whole characters only: an accent or an emoji is never cut in half.
    while (byteLength(stem + extension) > FILE_NAME_MAX_BYTES)
      stem = [...stem].slice(0, -1).join('')
    name = stem.trimEnd() + extension
  }
  return name
}

/** Bytes of a text in UTF-8, as a disk counts them. */
export function byteLength(text: string) {
  let bytes = 0
  for (const char of text) {
    const code = char.codePointAt(0)!
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
  }
  return bytes
}

/**
 * Programs and scripts that run with a double click on Windows or macOS: refused
 * whatever their contents (ADR 0006). An archive holding one is left to the antivirus.
 */
const BLOCKED_EXTENSIONS = new Set([
  'exe',
  'msi',
  'msp',
  'com',
  'scr',
  'pif',
  'cpl',
  'bat',
  'cmd',
  'ps1',
  'psm1',
  'vbs',
  'vbe',
  'js',
  'jse',
  'wsf',
  'wsh',
  'hta',
  'lnk',
  'reg',
  'inf',
  'dll',
  'sys',
  'jar',
  'appx',
  'msix',
  'application',
  'gadget',
  'scf',
  'url',
  'iso',
  'img',
  'vhd',
  'vhdx',
  'app',
  'pkg',
  'dmg',
  'command',
  'workflow',
  'action',
  'sh',
  'run',
  'deb',
  'rpm',
  'apk',
])

/** True for a program or a script (by its last extension, whatever its case). */
export function isBlockedFileName(name: string): boolean {
  const extension = name.split('.').pop()?.toLowerCase()
  return name.includes('.') && extension !== undefined && BLOCKED_EXTENSIONS.has(extension)
}

/** How deep a folder is: 1 at the project's root. */
export function folderDepth(
  folders: ReadonlyMap<string, FolderNode>,
  folderId: string | null,
): number {
  let depth = 0
  let current = folderId
  while (current) {
    depth++
    current = folders.get(current)?.parentId ?? null
  }
  return depth
}

/** Disks of Windows and macOS ignore case: "Devis.pdf" and "devis.pdf" are one file. */
export function sameName(a: string, b: string) {
  return a.toLocaleLowerCase('fr') === b.toLocaleLowerCase('fr')
}

/** "maquette.pdf", or "maquette (2).pdf" if taken, then (3)… */
export function freeName(name: string, taken: readonly string[]): string {
  if (!taken.some((other) => sameName(other, name))) return name
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const extension = dot > 0 ? name.slice(dot) : ''
  for (let n = 2; ; n++) {
    const candidate = `${stem} (${n})${extension}`
    if (!taken.some((other) => sameName(other, candidate))) return candidate
  }
}

/** The project's folder on the storage, set once: "RSW Refonte du site web". */
export function projectDirName(code: string, name: string): string {
  return cleanFileName(`${code} ${name}`) ?? code
}

export interface FolderNode {
  id: string
  parentId: string | null
  name: string
  kind: FolderKind | null
  deletedAt: Date | string | null
}

/**
 * The storage key of a file or folder from its place in the tree:
 * `projets/RSW Refonte du site web/Livrables/Maquettes/accueil.png`.
 *
 * In the trash, an item leaves the tree for `.corbeille/<id>/<name>` (and what
 * a trashed folder holds keeps its place under it), so restoring it, or putting
 * back a file of the same name, never collides. Old versions live apart, in
 * `.versions/<file id>/`: moving a file never moves them.
 */
export function storageKey(
  projectDir: string,
  folders: ReadonlyMap<string, FolderNode>,
  item: { id: string; folderId: string | null; name: string; deletedAt: Date | string | null },
): string {
  if (item.deletedAt) return [ROOT, projectDir, TRASH, item.id, item.name].join('/')
  const path: string[] = [item.name]
  let folderId = item.folderId
  while (folderId) {
    const folder = folders.get(folderId)
    if (!folder) throw new Error(`Unknown folder ${folderId}`)
    path.unshift(folder.name)
    if (folder.deletedAt) return [ROOT, projectDir, TRASH, folder.id, ...path].join('/')
    folderId = folder.parentId
  }
  return [ROOT, projectDir, ...path].join('/')
}

/** Where version `number` of a file is kept once a newer one replaces it. */
export function versionKey(projectDir: string, fileId: string, number: number, name: string) {
  return [ROOT, projectDir, VERSIONS, fileId, `${number} ${name}`].join('/')
}

/** Everything kept for a file's old versions. */
export function versionsKey(projectDir: string, fileId: string) {
  return [ROOT, projectDir, VERSIONS, fileId].join('/')
}

/** Everything kept in the trash for an item (a file, or a folder with what it holds). */
export function trashItemKey(projectDir: string, itemId: string) {
  return [ROOT, projectDir, TRASH, itemId].join('/')
}

/** A file being uploaded, before it takes its place. */
export function uploadKey(projectDir: string, uploadId: string) {
  return [ROOT, projectDir, UPLOADS, uploadId].join('/')
}

export function projectKey(projectDir: string) {
  return [ROOT, projectDir].join('/')
}

const ROOT = 'projets'
const TRASH = '.corbeille'
const VERSIONS = '.versions'
const UPLOADS = '.envois'

/** A folder and every folder under it, to refuse moving a folder into itself. */
export function subtreeIds(folders: Iterable<FolderNode>, rootId: string): Set<string> {
  const list = [...folders]
  const ids = new Set([rootId])
  let grew = true
  while (grew) {
    grew = false
    for (const folder of list) {
      if (folder.parentId && ids.has(folder.parentId) && !ids.has(folder.id)) {
        ids.add(folder.id)
        grew = true
      }
    }
  }
  return ids
}

type Access = { orgRole: OrgRole; projectRole: ProjectRole | null }

/** The team (not guests, not the direction) adds and arranges files; an admin can step in. */
export function canEditFiles(access: Access): boolean {
  return (
    access.orgRole === 'admin' ||
    access.projectRole === 'project_manager' ||
    access.projectRole === 'approver' ||
    access.projectRole === 'contributor'
  )
}

/** Guests see the shared deliverables only (cahier des charges: "consulter les livrables partagés"). */
export function seesAllFiles(access: Access): boolean {
  return access.projectRole !== 'guest' || access.orgRole === 'admin'
}

/** The folders a guest may open: Livrables and everything under it. */
export function guestFolderIds(folders: Iterable<FolderNode>): Set<string> {
  const list = [...folders]
  const ids = new Set<string>()
  for (const root of list.filter((folder) => folder.kind === 'deliverables')) {
    for (const id of subtreeIds(list, root.id)) ids.add(id)
  }
  return ids
}

/** Types the browser shows in the page; anything else downloads. Never SVG (it runs scripts). */
const PREVIEWABLE = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'application/pdf',
])

export function canPreview(contentType: string): boolean {
  return PREVIEWABLE.has(contentType.split(';')[0]!.trim().toLowerCase())
}

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  signature.every((byte, index) => bytes[offset + index] === byte)

/** The real type of an image or PDF from its first bytes, or null. */
export function sniffPreviewType(bytes: Uint8Array): string | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return 'image/gif'
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return 'image/webp'
  }
  // ....ftypavif
  if (startsWith(bytes, [0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66], 4)) return 'image/avif'
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf'
  return null
}

/**
 * The type a file is kept with. Only its first bytes make it an image or a PDF
 * (shown in the page): a page that calls itself "image/png" is not trusted and
 * is kept as plain bytes, always downloaded.
 */
export function storedContentType(declared: string, firstBytes: Uint8Array): string {
  const sniffed = sniffPreviewType(firstBytes)
  if (sniffed) return sniffed
  return canPreview(declared) ? 'application/octet-stream' : declared
}
