import { describe, expect, it } from 'vitest'
import { blockExcerpt, diffDocuments, diffFiles, diffWords } from './document-diff'
import type { DocumentBlock } from './documents'

const text = (value: string, styles: Record<string, boolean> = {}) => ({
  type: 'text',
  text: value,
  styles,
})
const paragraph = (id: string, value: string): DocumentBlock => ({
  id,
  type: 'paragraph',
  content: value ? [text(value)] : [],
})
const heading = (id: string, value: string, level = 2): DocumentBlock => ({
  id,
  type: 'heading',
  props: { level },
  content: [text(value)],
})
const kinds = (blocks: DocumentBlock[], other: DocumentBlock[]) =>
  diffDocuments(blocks, other).blocks.map((entry) => entry.change)

describe('diffWords', () => {
  it('keeps what did not change and marks the words that did', () => {
    expect(diffWords('La visite couvre six salles', 'La visite couvre sept salles')).toEqual([
      { kind: 'same', text: 'La visite couvre ' },
      { kind: 'removed', text: 'six' },
      { kind: 'added', text: 'sept' },
      { kind: 'same', text: ' salles' },
    ])
  })

  it('reads the same text back as one unchanged part, and nothing as nothing', () => {
    expect(diffWords('un deux', 'un deux')).toEqual([{ kind: 'same', text: 'un deux' }])
    expect(diffWords('', '')).toEqual([])
  })

  it('gives the added words when the text was empty, the removed ones when it became empty', () => {
    expect(diffWords('', 'neuf')).toEqual([{ kind: 'added', text: 'neuf' }])
    expect(diffWords('neuf', '')).toEqual([{ kind: 'removed', text: 'neuf' }])
  })

  it('falls back to the whole text, removed then added, when it is too long to compare', () => {
    const long = Array.from({ length: 2000 }, (_, i) => `mot${i}`).join(' ')
    const parts = diffWords(long, `${long} fin`)
    expect(parts.map((part) => part.kind)).toEqual(['removed', 'added'])
  })

  it('rebuilds both texts from its parts', () => {
    const before = 'Livraison le 28 novembre 2026, recette avec le client'
    const after = 'Livraison le 12 décembre 2026, recette avec le client du 8 au 10 décembre'
    const parts = diffWords(before, after)
    expect(
      parts
        .filter((p) => p.kind !== 'added')
        .map((p) => p.text)
        .join(''),
    ).toBe(before)
    expect(
      parts
        .filter((p) => p.kind !== 'removed')
        .map((p) => p.text)
        .join(''),
    ).toBe(after)
  })
})

describe('diffDocuments', () => {
  const base = [
    heading('h1', 'Périmètre'),
    paragraph('p1', 'Six salles'),
    paragraph('p2', 'Bornes'),
  ]

  it('finds nothing in two copies of the same text', () => {
    const diff = diffDocuments(base, JSON.parse(JSON.stringify(base)) as DocumentBlock[])
    expect(diff.summary).toEqual({ added: 0, changed: 0, removed: 0, files: 0, total: 0 })
    expect(diff.blocks.every((entry) => entry.change === 'same')).toBe(true)
  })

  it('marks an added, an edited and a removed block, in the order of the text', () => {
    const next = [
      heading('h1', 'Périmètre'),
      paragraph('p1', 'Sept salles'),
      paragraph('p3', 'Audio-description'),
    ]
    const diff = diffDocuments(base, next)
    expect(diff.blocks.map((entry) => [entry.change, entry.block.id])).toEqual([
      ['same', 'h1'],
      ['changed', 'p1'],
      ['removed', 'p2'],
      ['added', 'p3'],
    ])
    expect(diff.summary).toMatchObject({ added: 1, changed: 1, removed: 1, total: 3 })
    expect(diff.blocks[1]?.parts?.map((part) => part.kind)).toEqual(['removed', 'added', 'same'])
  })

  it('puts a removed block where it was, after the one before it', () => {
    const before = [paragraph('a', 'un'), paragraph('b', 'deux'), paragraph('c', 'trois')]
    const after = [paragraph('a', 'un'), paragraph('c', 'trois')]
    expect(diffDocuments(before, after).blocks.map((entry) => entry.block.id)).toEqual([
      'a',
      'b',
      'c',
    ])
  })

  it('puts a block removed at the very top first', () => {
    const before = [paragraph('a', 'un'), paragraph('b', 'deux')]
    const after = [paragraph('b', 'deux')]
    expect(kinds(before, after)).toEqual(['removed', 'same'])
  })

  it('names the section each block sits under', () => {
    const next = [
      heading('h1', 'Périmètre'),
      paragraph('p1', 'Six salles'),
      heading('h2', 'Planning'),
      paragraph('p9', 'Livraison en décembre'),
    ]
    const sections = diffDocuments(base, next).blocks.map((entry) => entry.section)
    // The block removed after "Six salles" is still in the section it was in.
    expect(sections).toEqual(['Périmètre', 'Périmètre', 'Périmètre', 'Planning', 'Planning'])
  })

  it('does not count a block that only moved', () => {
    const next = [
      heading('h1', 'Périmètre'),
      paragraph('p2', 'Bornes'),
      paragraph('p1', 'Six salles'),
    ]
    expect(diffDocuments(base, next).summary.total).toBe(0)
  })

  it('does not count empty paragraphs, which only space the page', () => {
    const next = [...base, paragraph('trail', ''), paragraph('gap', '')]
    expect(diffDocuments(base, next).summary.total).toBe(0)
  })

  it('counts a change of formatting as an edit, with the words unchanged', () => {
    const bold: DocumentBlock = {
      id: 'p1',
      type: 'paragraph',
      content: [text('Six salles', { bold: true })],
    }
    const diff = diffDocuments(base, [base[0]!, bold, base[2]!])
    expect(diff.summary.changed).toBe(1)
    expect(diff.blocks[1]?.parts).toEqual([{ kind: 'same', text: 'Six salles' }])
  })

  it('counts a change of block type (a paragraph made a heading) as an edit', () => {
    const next = [base[0]!, { ...heading('p1', 'Six salles', 3) }, base[2]!]
    expect(diffDocuments(base, next).summary.changed).toBe(1)
  })

  it('ignores properties left at their default', () => {
    const plain = { id: 'p1', type: 'paragraph', props: {}, content: [text('Six salles')] }
    const defaults = {
      ...plain,
      props: { textColor: 'default', backgroundColor: 'default', textAlignment: 'left' },
    }
    expect(diffDocuments([plain], [defaults]).summary.total).toBe(0)
  })

  it('finds a block again by what it says when its identifier changed', () => {
    const next = [heading('h1', 'Périmètre'), paragraph('new-id', 'Six salles'), base[2]!]
    expect(diffDocuments(base, next).summary.total).toBe(0)
  })

  it('reads the children of a block like blocks of their own, one level deeper', () => {
    const nest = (child: string): DocumentBlock[] => [
      { ...paragraph('l1', 'Salles'), children: [paragraph('l2', child)] },
    ]
    const diff = diffDocuments(nest('donjon'), nest('chapelle'))
    expect(diff.blocks.map((entry) => [entry.change, entry.depth])).toEqual([
      ['same', 0],
      ['changed', 1],
    ])
  })

  it('reads a table by its cells', () => {
    const table = (cell: string): DocumentBlock => ({
      id: 't',
      type: 'table',
      content: { type: 'tableContent', rows: [{ cells: [[text('EX-04')], [text(cell)]] }] },
    })
    const diff = diffDocuments([table('30 i/s')], [table('60 i/s')])
    expect(diff.summary.changed).toBe(1)
    expect(diff.blocks[0]?.parts?.some((part) => part.kind === 'added' && part.text === '60')).toBe(
      true,
    )
  })

  it('reads an image by its name', () => {
    const image = (name: string): DocumentBlock => ({ id: 'i', type: 'image', props: { name } })
    expect(diffDocuments([image('plan-a.png')], [image('plan-b.png')]).summary.changed).toBe(1)
  })

  it('compares two empty documents without a change', () => {
    expect(diffDocuments([], []).summary.total).toBe(0)
  })

  it('counts the files with the text', () => {
    const diff = diffDocuments(base, base, {
      before: [{ fileId: 'f1', name: 'ao.pdf', version: 1 }],
      after: [{ fileId: 'f1', name: 'ao.pdf', version: 2 }],
    })
    expect(diff.files).toEqual([{ kind: 'replaced', name: 'ao.pdf', from: 1, to: 2 }])
    expect(diff.summary).toMatchObject({ files: 1, total: 1 })
  })
})

describe('diffFiles', () => {
  const file = (fileId: string | null, name: string, version = 1) => ({ fileId, name, version })

  it('tells an added file, a removed one and a replaced one', () => {
    expect(
      diffFiles(
        [file('a', 'a.pdf'), file('b', 'b.pdf'), file('c', 'c.pdf')],
        [file('a', 'a.pdf'), file('c', 'c.pdf', 2), file('d', 'd.pdf')],
      ),
    ).toEqual([
      { kind: 'replaced', name: 'c.pdf', from: 1, to: 2 },
      { kind: 'added', name: 'd.pdf' },
      { kind: 'removed', name: 'b.pdf' },
    ])
  })

  it('finds an erased file again by its name', () => {
    expect(diffFiles([file(null, 'old.pdf')], [file(null, 'old.pdf')])).toEqual([])
  })
})

describe('blockExcerpt', () => {
  it('cuts a long text short, on one line', () => {
    const long: DocumentBlock = paragraph('p', `${'mot '.repeat(60)}\nfin`)
    const excerpt = blockExcerpt(long, 40)
    expect(excerpt.length).toBeLessThanOrEqual(40)
    expect(excerpt.endsWith('…')).toBe(true)
    expect(excerpt).not.toContain('\n')
  })

  it('says what an image is called', () => {
    expect(blockExcerpt({ id: 'i', type: 'image', props: { name: 'plan.png' } })).toBe('plan.png')
  })
})
