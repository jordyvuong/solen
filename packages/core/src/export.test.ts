import { describe, expect, it } from 'vitest'
import { canExportProject, plainBlocks, toCsv } from './export'

describe('canExportProject', () => {
  it('is for who manages the project: its managers and the administrators', () => {
    expect(canExportProject({ orgRole: 'member', projectRole: 'project_manager' })).toBe(true)
    expect(canExportProject({ orgRole: 'admin', projectRole: null })).toBe(true)
  })

  it('is not for the team, the guests or the direction', () => {
    for (const projectRole of ['approver', 'contributor', 'guest'] as const) {
      expect(canExportProject({ orgRole: 'member', projectRole })).toBe(false)
    }
    expect(canExportProject({ orgRole: 'executive', projectRole: null })).toBe(false)
  })
})

describe('toCsv', () => {
  it('quotes what holds a separator, a quote or a new line', () => {
    expect(toCsv(['A', 'B'], [['un; deux', 'il a dit "oui"\npuis non']])).toBe(
      '\uFEFFA;B\r\n"un; deux";"il a dit ""oui""\npuis non"\r\n',
    )
  })

  it('leaves an empty cell for nothing, and writes numbers as they are', () => {
    expect(toCsv(['A', 'B', 'C'], [[null, undefined, -3]])).toBe('\uFEFFA;B;C\r\n;;-3\r\n')
  })

  it('never lets a typed value run as a formula', () => {
    const [, row] = toCsv(['A', 'B', 'C', 'D'], [['=1+1', '+33', '-x', '@SUM']]).split('\r\n')
    expect(row).toBe("'=1+1;'+33;'-x;'@SUM")
  })
})

describe('plainBlocks', () => {
  it('writes the decisions and actions of notes as paragraphs, children included', () => {
    const text = { type: 'text', text: 'On garde B', styles: {} }
    const [list] = plainBlocks([
      {
        id: '1',
        type: 'bulletListItem',
        content: [],
        children: [{ id: '2', type: 'decision', content: [text] }],
      },
    ])
    expect(list?.children).toMatchObject([
      { type: 'paragraph', content: [{ text: 'Décision : ' }, { text: 'On garde B' }] },
    ])
  })
})
