import { describe, expect, test } from 'bun:test'
import { type FileContents, parseDiffFromFile } from '@pierre/diffs'
import { checkCitedLine, guideBlock } from './guide-jump.ts'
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
    cited: { side, line, quote },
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

describe('guideBlock', () => {
  const file = (lines: string[]) => ({ name: 'src/a.ts', contents: lines.join('\r\n') })
  const source = [
    'function run() {',
    '  const options = {',
    '    from: start,',
    '',
    '    to: end,',
    '  }',
    '  return fetch(options)',
    '}',
    'other()',
  ]
  const cited = (line: number, quote: string) => ({
    path: 'src/a.ts',
    side: 'additions' as const,
    line,
    quote,
  })

  test('a new file highlights the nearest block including blank lines, from any cited edge', () => {
    const diff = parseDiffFromFile(null, file(source))
    for (const n of [2, 3, 5, 6]) {
      expect(guideBlock(diff, cited(n, source[n - 1] as string))).toEqual({
        startLine: 2,
        endLine: 6,
      })
    }
    expect(guideBlock(diff, cited(7, '  return fetch(options)'))).toEqual({
      startLine: 1,
      endLine: 8,
    })
  })

  test('a one-line edit can include unchanged block boundaries on either side', () => {
    const before = ['run(', '  old,', ')']
    const after = ['run(', '  next,', ')']
    const diff = parseDiffFromFile(file(before), file(after))
    const block = { startLine: 1, endLine: 3 }
    expect(guideBlock(diff, cited(2, '  next,'))).toEqual(block)
    expect(guideBlock(diff, { ...cited(2, '  old,'), side: 'deletions' })).toEqual(block)
    expect(guideBlock(diff, cited(2, '  old,'))).toBeNull()
    expect(guideBlock(diff, cited(1, 'run('))).toBeNull()
  })

  test('an indented block ends before its sibling or at EOF', () => {
    const diff = parseDiffFromFile(null, file(['first:', '\ta', '\tb', 'next:', '\tc']))
    expect(guideBlock(diff, cited(2, '\ta'))).toEqual({ startLine: 1, endLine: 3 })
    expect(guideBlock(diff, cited(4, 'next:'))).toEqual({ startLine: 4, endLine: 5 })
  })

  test('a closing brace outside the hunk falls back to just the contiguous change', () => {
    const tail = [...Array.from({ length: 12 }, (_, i) => `  step${i}()`), '}']
    const diff = parseDiffFromFile(
      file(['run {', ...tail]),
      file(['run {', '  a()', '  b()', ...tail]),
    )
    expect(guideBlock(diff, cited(2, '  a()'))).toEqual({ startLine: 2, endLine: 3 })
  })

  test('hiding a whitespace change removes its highlight', () => {
    expect(guideBlock(withoutWhitespace, cited(10, '  line 10'))).toBeNull()
  })
})
