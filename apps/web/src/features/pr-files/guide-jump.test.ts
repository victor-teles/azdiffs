import { describe, expect, test } from 'bun:test'
import { type FileContents, parseDiffFromFile } from '@pierre/diffs'
import { checkCitedLine } from './guide-jump.ts'
import { whitespaceHiddenDiff } from './whitespace.ts'

// Hand-written fixtures only: no real organization, person, or code.

const contents = (changes: Record<number, string>, cacheKey: string): FileContents => ({
  name: 'src/a.ts',
  contents: `${Array.from({ length: 60 }, (_, index) => changes[index + 1] ?? `line ${index + 1}`).join('\r\n')}\r\n`,
  cacheKey,
})
// Line 10 only moves to the right; line 40 is rewritten.
const before = contents({}, 'old')
const after = contents({ 10: '  line 10', 40: 'LINE 40' }, 'new')
const full = parseDiffFromFile(before, after)
const withoutWhitespace = whitespaceHiddenDiff(before, after)

type Input = Parameters<typeof checkCitedLine>[0]
const ready: Input['summary'] = {
  notice: null,
  stats: { additions: 2, deletions: 2 },
  whitespaceHidden: false,
}
const check = (
  side: 'additions' | 'deletions',
  line: number,
  quote: string,
  input: Partial<Input> = {},
) =>
  checkCitedLine({
    summary: ready,
    fileDiff: full,
    finding: { side, line, quote },
    revealed: false,
    ...input,
  })

describe('checkCitedLine', () => {
  test('a changed line with the cited text is ready, on either side', () => {
    expect(check('additions', 40, 'LINE 40')).toBe('ready')
    expect(check('deletions', 40, 'line 40')).toBe('ready')
    expect(check('additions', 10, '  line 10')).toBe('ready')
  })

  test('another text, another side and lines past the end are missing, never approximated', () => {
    expect(check('additions', 40, 'line 40')).toBe('missing')
    expect(check('additions', 41, 'LINE 40')).toBe('missing')
    expect(check('additions', 999, 'LINE 40')).toBe('missing')
  })

  test('a line that is only context is not a change', () => {
    expect(check('additions', 25, 'line 25')).toBe('missing')
    expect(check('additions', 39, 'line 39')).toBe('missing')
  })

  test('hidden whitespace is offered, then awaited once the reviewer asks for it', () => {
    const hidden = { ...ready, whitespaceHidden: true }
    const input = { summary: hidden, fileDiff: withoutWhitespace }
    expect(check('additions', 10, '  line 10', input)).toBe('hidden')
    expect(check('additions', 40, 'LINE 40', input)).toBe('ready')
    expect(check('additions', 10, '  line 10', { ...input, revealed: true })).toBe('waiting')
    expect(check('additions', 10, '  line 10', { revealed: true })).toBe('ready')
  })

  test('waits for a diff on its way and gives up on one that cannot come', () => {
    const without = (notice: NonNullable<Input['summary']>['notice']) =>
      check('additions', 40, 'LINE 40', { summary: { ...ready, stats: null, notice } })
    expect(without({ kind: 'loading' })).toBe('waiting')
    expect(without({ kind: 'not-loaded' })).toBe('waiting')
    expect(without({ kind: 'binary' })).toBe('unavailable')
    expect(without({ kind: 'too-large', reason: 'size', bytes: 1 })).toBe('unavailable')
    expect(without({ kind: 'error', message: 'x' })).toBe('unavailable')
    expect(check('additions', 40, 'LINE 40', { summary: undefined })).toBe('unavailable')
  })
})
