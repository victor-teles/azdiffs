import { describe, expect, test } from 'bun:test'
import { availablePair, distinctScreenshots, withSide } from './screenshots.ts'

// Hand-written fixtures only: no real organization, person, or code.
const resolve = (src: string) =>
  src.startsWith('https://here.test/') ? src.replace(/\?.*$/, '') : null

describe('distinctScreenshots', () => {
  test('keeps loadable images once, in document order, with the first caption', () => {
    expect(
      distinctScreenshots(
        [
          { src: 'https://elsewhere.test/x.png', alt: 'External' },
          { src: 'https://here.test/a.png', alt: 'Before' },
          { src: 'https://here.test/a.png?download=1', alt: 'Before again' },
          { src: 'https://here.test/b.png', alt: '' },
        ],
        resolve,
      ),
    ).toEqual([
      {
        src: 'https://here.test/a.png',
        alt: 'Before',
        url: 'https://here.test/a.png',
        position: 1,
      },
      { src: 'https://here.test/b.png', alt: '', url: 'https://here.test/b.png', position: 2 },
    ])
  })
})

describe('the pair', () => {
  test('starts with the first two and needs two', () => {
    expect(availablePair(null, ['a', 'b', 'c'])).toEqual(['a', 'b'])
    expect(availablePair(null, ['a'])).toBeNull()
    expect(availablePair(null, [])).toBeNull()
  })

  test('is kept until one of its images goes away', () => {
    expect(availablePair(['c', 'a'], ['a', 'b', 'c'])).toEqual(['c', 'a'])
    expect(availablePair(['c', 'a'], ['a', 'b'])).toEqual(['a', 'b'])
  })

  test('never shows the same image twice', () => {
    expect(withSide(['a', 'b'], 0, 'c')).toEqual(['c', 'b'])
    expect(withSide(['a', 'b'], 1, 'c')).toEqual(['a', 'c'])
    expect(withSide(['a', 'b'], 0, 'b')).toEqual(['b', 'a'])
    expect(withSide(['a', 'b'], 1, 'a')).toEqual(['b', 'a'])
  })
})
