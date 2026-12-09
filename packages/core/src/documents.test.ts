import { describe, expect, it } from 'vitest'
import {
  blankSpec,
  isBlankPhotograph,
  samePhotograph,
  canEditDocuments,
  canReadDocuments,
  documentBytes,
  isBlocks,
  SPEC_SECTIONS,
  specTemplate,
} from './documents'

describe('specTemplate', () => {
  it('has a heading and an empty paragraph for each section, in order', () => {
    const blocks = specTemplate()
    expect(blocks).toHaveLength(SPEC_SECTIONS.length * 2)
    expect(blocks.filter((block) => block.type === 'heading')).toHaveLength(SPEC_SECTIONS.length)
    expect(blocks[0]).toMatchObject({ type: 'heading', props: { level: 2 } })
    expect(blocks[1]).toMatchObject({ type: 'paragraph', content: [] })
  })

  it('is a valid document, with unique ids, the same every time', () => {
    const blocks = specTemplate()
    expect(isBlocks(blocks)).toBe(true)
    expect(new Set(blocks.map((block) => block.id)).size).toBe(blocks.length)
    expect(specTemplate()).toEqual(blocks)
  })
})

describe('blankSpec', () => {
  it('is one empty line, a valid document', () => {
    expect(blankSpec()).toMatchObject([{ type: 'paragraph', content: [] }])
    expect(isBlocks(blankSpec())).toBe(true)
  })
})

describe('who edits and who reads', () => {
  it('lets the team and admins write', () => {
    expect(canEditDocuments({ orgRole: 'member', projectRole: 'project_manager' })).toBe(true)
    expect(canEditDocuments({ orgRole: 'member', projectRole: 'approver' })).toBe(true)
    expect(canEditDocuments({ orgRole: 'member', projectRole: 'contributor' })).toBe(true)
    expect(canEditDocuments({ orgRole: 'admin', projectRole: null })).toBe(true)
  })

  it('keeps guests and the direction from writing', () => {
    expect(canEditDocuments({ orgRole: 'member', projectRole: 'guest' })).toBe(false)
    expect(canEditDocuments({ orgRole: 'executive', projectRole: null })).toBe(false)
    expect(canEditDocuments({ orgRole: 'member', projectRole: null })).toBe(false)
  })

  it('lets the team, the direction and admins read, not guests', () => {
    expect(canReadDocuments({ orgRole: 'member', projectRole: 'contributor' })).toBe(true)
    expect(canReadDocuments({ orgRole: 'executive', projectRole: null })).toBe(true)
    expect(canReadDocuments({ orgRole: 'admin', projectRole: null })).toBe(true)
    expect(canReadDocuments({ orgRole: 'member', projectRole: 'guest' })).toBe(false)
    expect(canReadDocuments({ orgRole: 'member', projectRole: null })).toBe(false)
  })
})

describe('isBlocks', () => {
  it('accepts blocks, nested ones too', () => {
    expect(isBlocks([])).toBe(true)
    expect(
      isBlocks([{ id: 'a', type: 'paragraph', children: [{ id: 'b', type: 'paragraph' }] }]),
    ).toBe(true)
  })

  it('refuses what is not a list of blocks', () => {
    for (const value of [
      null,
      'text',
      {},
      [null],
      [{}],
      [{ id: 'a' }],
      [{ type: 'paragraph' }],
      [{ id: '', type: 'paragraph' }],
      [{ id: 'a', type: 'paragraph', children: 'x' }],
      [{ id: 'a', type: 'paragraph', children: [{ id: 'b' }] }],
    ]) {
      expect(isBlocks(value)).toBe(false)
    }
  })

  it('refuses blocks nested far too deep', () => {
    let block: Record<string, unknown> = { id: 'leaf', type: 'paragraph' }
    for (let depth = 0; depth < 40; depth++) {
      block = { id: `n${depth}`, type: 'paragraph', children: [block] }
    }
    expect(isBlocks([block])).toBe(false)
  })
})

describe('documentBytes', () => {
  it('counts bytes, not characters', () => {
    expect(documentBytes('é')).toBe(4) // "é" with its quotes, in UTF-8
    expect(documentBytes('€')).toBe(5)
    expect(documentBytes('😀')).toBe(6)
    expect(documentBytes([])).toBe(2)
  })
})

describe('photographs of a version', () => {
  const file = { fileId: 'f', version: 1 }
  const written = [{ id: 'a', type: 'paragraph', content: [{ type: 'text', text: 'x' }] }]

  it('is blank with the sections alone, not with text or a document of reference', () => {
    expect(isBlankPhotograph({ content: specTemplate(), files: [] })).toBe(true)
    expect(isBlankPhotograph({ content: blankSpec(), files: [] })).toBe(true)
    expect(isBlankPhotograph({ content: blankSpec(), files: [file] })).toBe(false)
    expect(isBlankPhotograph({ content: written, files: [] })).toBe(false)
    const nested = [{ id: 'h', type: 'heading', content: [], children: written }]
    expect(isBlankPhotograph({ content: nested, files: [] })).toBe(false)
    const table = [{ id: 't', type: 'table', content: { type: 'tableContent', rows: [] } }]
    expect(isBlankPhotograph({ content: table, files: [] })).toBe(false)
  })

  it('compares text and files, whatever the order of keys and files', () => {
    const a = { content: written, files: [file, { fileId: 'g', version: 2 }] }
    const reordered = [{ content: [{ text: 'x', type: 'text' }], type: 'paragraph', id: 'a' }]
    expect(samePhotograph(a, { content: reordered, files: [...a.files].reverse() })).toBe(true)
    expect(samePhotograph(a, { ...a, files: [file, { fileId: 'g', version: 3 }] })).toBe(false)
    expect(samePhotograph(a, { ...a, content: blankSpec() })).toBe(false)
  })
})
