import { afterEach, describe, expect, test } from 'bun:test'
import { setLocale } from '../../i18n/locale.ts'
import { rowDecoration } from './tree-decorations.ts'

describe('rowDecoration (the tree row lane)', () => {
  test('line counts in the addition / deletion colors, titled in words', () => {
    expect(rowDecoration({ additions: 12, deletions: 3 }, false)).toEqual({
      text: '+12 −3',
      parts: [
        { text: '+12', color: 'var(--azd-added)' },
        { text: ' −3', color: 'var(--azd-deleted)' },
      ],
      title: '12 additions, 3 deletions',
    })
  })

  test('only the side that changed; an empty change still shows +0', () => {
    expect(rowDecoration({ additions: 0, deletions: 4 }, false)?.text).toBe('−4')
    expect(rowDecoration({ additions: 1, deletions: 0 }, false)?.title).toBe(
      '1 addition, 0 deletions',
    )
    expect(rowDecoration({ additions: 0, deletions: 0 }, false)?.text).toBe('+0')
  })

  test('viewed adds a check titled "Viewed" (not color alone), counts known or not', () => {
    expect(rowDecoration({ additions: 2, deletions: 2 }, true)).toMatchObject({
      text: '+2 −2 ✓',
      title: 'Viewed · 2 additions, 2 deletions',
    })
    expect(rowDecoration(null, true)).toEqual({
      text: '✓',
      parts: [{ text: '✓', color: 'var(--azd-muted)' }],
      title: 'Viewed',
    })
  })

  test('nothing to show: no decoration', () => {
    expect(rowDecoration(undefined, false)).toBeNull()
    expect(rowDecoration(null, false)).toBeNull()
  })
})

describe('rowDecoration in other languages', () => {
  afterEach(() => setLocale('en'))

  test('pt-BR: plural words and "Visto"', () => {
    setLocale('pt-BR')
    expect(rowDecoration({ additions: 1, deletions: 0 }, true)?.title).toBe(
      'Visto · 1 adição, 0 remoções',
    )
    expect(rowDecoration({ additions: 12, deletions: 1 }, false)?.title).toBe(
      '12 adições, 1 remoção',
    )
  })

  test('es: plural words', () => {
    setLocale('es')
    expect(rowDecoration({ additions: 2, deletions: 1 }, false)?.title).toBe(
      '2 adiciones, 1 eliminación',
    )
  })
})
