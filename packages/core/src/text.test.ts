import { describe, expect, it } from 'vitest'
import { slugify } from './text'

describe('slugify', () => {
  it('lowercases, strips accents and joins words with dashes', () => {
    expect(slugify('Atelier Dupont & Fils')).toBe('atelier-dupont-fils')
    expect(slugify('Château de Versailles — Vidéo 360')).toBe('chateau-de-versailles-video-360')
  })

  it('trims leading and trailing separators', () => {
    expect(slugify('  --Ariane!  ')).toBe('ariane')
  })

  it('returns an empty string when nothing is usable', () => {
    expect(slugify('***')).toBe('')
  })

  it('caps the length at 64 characters without a trailing dash', () => {
    const slug = slugify('a'.repeat(63) + ' b')
    expect(slug.length).toBeLessThanOrEqual(64)
    expect(slug.endsWith('-')).toBe(false)
  })
})
