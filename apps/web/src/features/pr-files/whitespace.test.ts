import { describe, expect, test } from 'bun:test'
import { type FileContents, parseDiffFromFile } from '@pierre/diffs'
import type { ChangedFile } from './change-set.ts'
import { buildFileDiff, diffStats, lineTextOf, type SideContent } from './diff-items.ts'
import { normalizeForDiff, normalizeLine, whitespaceHiddenDiff } from './whitespace.ts'

// Hand-written fixtures only: no real organization, person, or code. These tests are also
// the probe that `@pierre/diffs` still keeps real text and real line numbers when its hunks
// come from other text; if they fail after an upgrade, do not ship the option.

const lines = (count: number, changes: Record<number, string> = {}) =>
  `${Array.from({ length: count }, (_, index) => changes[index + 1] ?? `line ${index + 1}`).join('\n')}\n`

const file = (name: string, contents: string, cacheKey: string): FileContents => ({
  name,
  contents,
  cacheKey,
})

const hidden = (oldText: string, newText: string, newName = 'src/a.ts') =>
  whitespaceHiddenDiff(file('src/a.ts', oldText, 'old'), file(newName, newText, 'new'))

describe('normalizeLine', () => {
  test('leading, trailing and inner whitespace', () => {
    expect(normalizeLine('    a')).toBe('a')
    expect(normalizeLine('\t\ta')).toBe('a')
    expect(normalizeLine('a   ')).toBe('a')
    expect(normalizeLine('a   b')).toBe(normalizeLine('a b'))
    expect(normalizeLine('a\tb')).toBe(normalizeLine('a b'))
    expect(normalizeLine('a\r')).toBe('a')
    expect(normalizeLine('   ')).toBe(normalizeLine(''))
  })

  test('whitespace that appears or disappears inside a line is a change', () => {
    expect(normalizeLine('a b')).not.toBe(normalizeLine('ab'))
    expect(normalizeLine('a=b')).not.toBe(normalizeLine('a = b'))
  })
})

describe('normalizeForDiff', () => {
  test.each([
    ['with a final line break', 'a\n  b\nc\n'],
    ['without a final line break', 'a\n  b\nc'],
    ['with CRLF', 'a\r\n  b\r\nc\r\n'],
    ['a lone line break', '\n'],
    ['blank lines', 'a\n\n\nb\n'],
    ['empty', ''],
  ])('keeps the line count %s', (_, text) => {
    const real = parseDiffFromFile(file('a', '', 'x'), file('a', text, 'y'))
    const normalized = normalizeForDiff(text)
    const count = normalized === '' ? 0 : normalized.split('\n').length - 1
    expect(count).toBe(real.additionLines.length)
  })

  test('empty stays empty and every other text ends with one line break', () => {
    expect(normalizeForDiff('')).toBe('')
    expect(normalizeForDiff('a')).toBe('a\n')
    expect(normalizeForDiff('  a  \r\n\tb\r\n')).toBe('a\nb\n')
  })
})

describe('whitespaceHiddenDiff', () => {
  test('an indentation-only change is not a change', () => {
    expect(hidden(lines(40), lines(40, { 12: '    line 12' })).hunks).toEqual([])
  })

  test('trailing whitespace is not a change', () => {
    expect(hidden(lines(40), lines(40, { 12: 'line 12   ' })).hunks).toEqual([])
  })

  test('a different amount of inner whitespace is not a change', () => {
    expect(hidden('foo(1,  2)\n', 'foo(1, 2)\n').hunks).toEqual([])
  })

  test('a line with a real change shows, on its real line number', () => {
    const diff = hidden(lines(20, { 8: '  return a' }), lines(20, { 8: '    return b' }))
    expect(diff.hunks).toHaveLength(1)
    expect(diffStats(diff)).toEqual({ additions: 1, deletions: 1 })
    const block = diff.hunks[0]?.hunkContent.find((content) => content.type === 'change')
    expect(block).toMatchObject({ additionLineIndex: 7, deletionLineIndex: 7 })
    expect(lineTextOf(diff, 'additions', 8)).toBe('    return b')
  })

  test('only the real change is counted when whitespace changed elsewhere', () => {
    const diff = hidden(
      lines(60),
      lines(60, { 5: '\tline 5', 30: 'line 30 changed', 55: 'line   55 ' }),
    )
    expect(diffStats(diff)).toEqual({ additions: 1, deletions: 1 })
    const changed = diff.hunks.flatMap((hunk) =>
      hunk.hunkContent.filter((content) => content.type === 'change'),
    )
    expect(changed).toHaveLength(1)
    expect(changed[0]).toMatchObject({ additionLineIndex: 29 })
  })

  test('CRLF versus LF: every line changes when shown, none when hidden', () => {
    const lf = lines(26)
    const crlf = lf.replaceAll('\n', '\r\n')
    expect(hidden(lf, crlf).hunks).toEqual([])
    const modified: ChangedFile = {
      path: 'src/a.ts',
      change: 'modified',
      objectId: 'new',
      originalObjectId: 'old',
      changeTrackingId: 1,
    }
    const text = (value: string): SideContent => ({
      state: 'loaded',
      content: { kind: 'text', text: value },
    })
    const shown = buildFileDiff(modified, text(lf), text(crlf), 'base')
    expect(shown === null ? null : diffStats(shown)).toEqual({ additions: 26, deletions: 26 })
    const oneEdit = buildFileDiff(
      modified,
      text(lf),
      text(lines(26, { 13: 'line 13 edited' }).replaceAll('\n', '\r\n')),
      'base',
      { hideWhitespace: true },
    )
    expect(oneEdit === null ? null : diffStats(oneEdit)).toEqual({ additions: 1, deletions: 1 })
  })

  test('a final line break that was only removed is not a change', () => {
    expect(hidden('a\nb\n', 'a\nb').hunks).toEqual([])
  })

  test('an added blank line is a change', () => {
    expect(diffStats(hidden('a\nb\n', 'a\n\nb\n'))).toEqual({ additions: 1, deletions: 0 })
  })

  test('the real text is kept, whitespace and line breaks included', () => {
    const real = 'a\n\tb  \r\nc\n'
    const diff = hidden('a\nb\nc\n', real)
    expect(diff.hunks).toEqual([])
    expect(diff.additionLines).toHaveLength(3)
    expect(diff.additionLines[1]).toBe('\tb  \r\n')
    expect(lineTextOf(diff, 'additions', 2)).toBe('\tb  ')
    expect(lineTextOf(diff, 'deletions', 2)).toBe('b')
  })

  test('its cache key never equals the normal diff of the same files', () => {
    const oldFile = file('src/a.ts', lines(5), 'old')
    const newFile = file('src/a.ts', lines(5, { 2: ' line 2' }), 'new')
    const key = whitespaceHiddenDiff(oldFile, newFile).cacheKey
    expect(key).toBeDefined()
    expect(key).not.toBe(parseDiffFromFile(oldFile, newFile).cacheKey)
  })

  test('a rename with only whitespace changes is a pure rename', () => {
    const diff = hidden('a\nb\n', '  a\n  b\n', 'src/b.ts')
    expect(diff.type).toBe('rename-pure')
    expect(diff.prevName).toBe('src/a.ts')
  })
})
