import { describe, expect, it } from 'vitest'
import {
  byteLength,
  canEditFiles,
  canPreview,
  cleanFileName,
  FILE_NAME_MAX,
  freeName,
  taskFolderName,
  isBlockedFileName,
  storedContentType,
  guestFolderIds,
  projectDirName,
  seesAllFiles,
  storageKey,
  subtreeIds,
  versionKey,
  type FolderNode,
} from './files'

describe('cleanFileName', () => {
  it('keeps ordinary names, accents included', () => {
    expect(cleanFileName('Devis été 2026.pdf')).toBe('Devis été 2026.pdf')
  })

  it('replaces what a disk refuses and trims the rest', () => {
    expect(cleanFileName('  a/b\\c:d*e?"f<g>h|i.txt ')).toBe('a-b-c-d-e--f-g-h-i.txt')
    expect(cleanFileName('..env')).toBe('env')
    expect(cleanFileName('rapport. ')).toBe('rapport')
    expect(cleanFileName('CON.txt')).toBe('_CON.txt')
  })

  it('removes the invisible characters that disguise a name', () => {
    expect(cleanFileName('facture\u202Efdp.exe')).toBe('facturefdp.exe')
    expect(cleanFileName('de\u200Bvis.pdf')).toBe('devis.pdf')
  })

  it('keeps a name within the bytes a disk allows, never cutting a character', () => {
    const name = cleanFileName(`${'é'.repeat(150)}.pdf`)!
    expect(byteLength(name)).toBeLessThanOrEqual(200)
    expect(name.endsWith('é.pdf')).toBe(true)
    const emoji = cleanFileName(`${'📄'.repeat(80)}.txt`)!
    expect(byteLength(emoji)).toBeLessThanOrEqual(200)
    expect(emoji).not.toContain('\ufffd')
  })

  it('returns null when nothing is left', () => {
    expect(cleanFileName('...')).toBeNull()
    expect(cleanFileName('   ')).toBeNull()
  })

  it('cuts a long name and keeps its extension', () => {
    const name = cleanFileName(`${'a'.repeat(300)}.docx`)
    expect(name).toHaveLength(FILE_NAME_MAX)
    expect(name?.endsWith('.docx')).toBe(true)
  })
})

describe('blocked and sniffed files', () => {
  it('refuses programs and scripts, whatever their case', () => {
    for (const name of [
      'setup.exe',
      'Facture.PDF.exe',
      'run.ps1',
      'a.bat',
      'x.lnk',
      'install.dmg',
    ]) {
      expect(isBlockedFileName(name)).toBe(true)
    }
    for (const name of ['devis.pdf', 'site.zip', 'exe', 'maquette.png', 'index.html']) {
      expect(isBlockedFileName(name)).toBe(false)
    }
  })

  it('trusts the first bytes, not the declared type, to show a file', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])
    const bytes = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0))
    const html = bytes('<html><script>alert(1)</script>')
    const pdf = bytes('%PDF-1.7')
    expect(storedContentType('application/octet-stream', png)).toBe('image/png')
    expect(storedContentType('image/png', html)).toBe('application/octet-stream')
    expect(storedContentType('application/pdf', pdf)).toBe('application/pdf')
    expect(storedContentType('text/html', html)).toBe('text/html')
    expect(canPreview(storedContentType('image/svg+xml', html))).toBe(false)
  })
})

describe('taskFolderName', () => {
  it('names a task’s folder by its number and title, briefly and safely', () => {
    expect(taskFolderName('RSW-12', 'Maquette : accueil')).toBe('RSW-12 Maquette - accueil')
    expect(taskFolderName('RSW-1', 'x'.repeat(200))).toHaveLength(60)
  })
})

describe('freeName', () => {
  it('numbers a taken name, whatever its case', () => {
    expect(freeName('plan.pdf', ['autre.pdf'])).toBe('plan.pdf')
    expect(freeName('plan.pdf', ['Plan.PDF'])).toBe('plan (2).pdf')
    expect(freeName('plan.pdf', ['plan.pdf', 'plan (2).pdf'])).toBe('plan (3).pdf')
    expect(freeName('Notes', ['notes'])).toBe('Notes (2)')
  })
})

describe('storage keys', () => {
  const dir = projectDirName('RSW', 'Refonte du site web')
  const folders = new Map<string, FolderNode>([
    [
      'liv',
      { id: 'liv', parentId: null, name: 'Livrables', kind: 'deliverables', deletedAt: null },
    ],
    ['maq', { id: 'maq', parentId: 'liv', name: 'Maquettes', kind: null, deletedAt: null }],
    ['old', { id: 'old', parentId: null, name: 'Archives', kind: null, deletedAt: new Date() }],
    ['sub', { id: 'sub', parentId: 'old', name: '2025', kind: null, deletedAt: null }],
  ])
  const file = { id: 'f1', name: 'accueil.png', deletedAt: null }

  it('mirror the folders, readable without Ariane', () => {
    expect(dir).toBe('RSW Refonte du site web')
    expect(storageKey(dir, folders, { ...file, folderId: 'maq' })).toBe(
      'projets/RSW Refonte du site web/Livrables/Maquettes/accueil.png',
    )
    expect(storageKey(dir, folders, { ...file, folderId: null })).toBe(
      'projets/RSW Refonte du site web/accueil.png',
    )
  })

  it('put a trashed item, and what a trashed folder holds, apart', () => {
    expect(storageKey(dir, folders, { ...file, folderId: 'maq', deletedAt: new Date() })).toBe(
      'projets/RSW Refonte du site web/.corbeille/f1/accueil.png',
    )
    expect(storageKey(dir, folders, { ...file, folderId: 'sub' })).toBe(
      'projets/RSW Refonte du site web/.corbeille/old/Archives/2025/accueil.png',
    )
  })

  it('keep old versions out of the tree', () => {
    expect(versionKey(dir, 'f1', 2, 'accueil.png')).toBe(
      'projets/RSW Refonte du site web/.versions/f1/2 accueil.png',
    )
  })

  it('know a folder’s subtree', () => {
    expect([...subtreeIds(folders.values(), 'liv')].sort()).toEqual(['liv', 'maq'])
  })
})

describe('rights', () => {
  it('lets the team edit, guests and the direction read', () => {
    expect(canEditFiles({ orgRole: 'member', projectRole: 'contributor' })).toBe(true)
    expect(canEditFiles({ orgRole: 'member', projectRole: 'guest' })).toBe(false)
    expect(canEditFiles({ orgRole: 'executive', projectRole: null })).toBe(false)
    expect(canEditFiles({ orgRole: 'admin', projectRole: null })).toBe(true)
  })

  it('shows guests the deliverables only', () => {
    expect(seesAllFiles({ orgRole: 'member', projectRole: 'guest' })).toBe(false)
    expect(seesAllFiles({ orgRole: 'executive', projectRole: null })).toBe(true)
    const folders: FolderNode[] = [
      { id: 'liv', parentId: null, name: 'Livrables', kind: 'deliverables', deletedAt: null },
      { id: 'maq', parentId: 'liv', name: 'Maquettes', kind: null, deletedAt: null },
      { id: 'fac', parentId: null, name: 'Factures', kind: 'invoices', deletedAt: null },
    ]
    expect([...guestFolderIds(folders)].sort()).toEqual(['liv', 'maq'])
  })

  it('previews images and PDF, never SVG', () => {
    expect(canPreview('image/png')).toBe(true)
    expect(canPreview('application/pdf; charset=binary')).toBe(true)
    expect(canPreview('image/svg+xml')).toBe(false)
    expect(canPreview('text/html')).toBe(false)
  })
})
