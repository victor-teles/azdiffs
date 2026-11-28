import { describe, expect, test } from 'bun:test'
import {
  applySuggestion,
  extractSuggestions,
  linesOf,
  readTextFile,
  sameLines,
  suggestionCommitMessage,
  suggestionInsert,
  suggestionLines,
  suggestionRows,
  suggestionText,
  toBase64,
} from './suggestions.ts'

const bytes = (text: string) => new TextEncoder().encode(text)
const text = (value: Uint8Array) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(value)
const BOM = '﻿'

describe('extractSuggestions', () => {
  test('one block, with its lines and indentation', () => {
    expect(extractSuggestions('Try:\n```suggestion\n  return 1\n}\n```\nThanks')).toEqual([
      { lines: ['  return 1', '}'] },
    ])
  })

  test('several blocks, tildes, longer fences, CRLF comments', () => {
    const comment =
      '```suggestion\na\n```\r\ntext\r\n~~~suggestion\r\nb\r\n~~~\r\n````suggestion\n```\n````'
    expect(extractSuggestions(comment)).toEqual([
      { lines: ['a'] },
      { lines: ['b'] },
      { lines: ['```'] },
    ])
  })

  test('an empty block deletes the lines', () => {
    expect(extractSuggestions('```suggestion\n```')).toEqual([{ lines: [] }])
  })

  test('other code blocks, a suggestion quoted inside one, and inline code are not suggestions', () => {
    expect(extractSuggestions('```ts\nconst a = 1\n```')).toEqual([])
    expect(extractSuggestions('````markdown\n```suggestion\nx\n```\n````')).toEqual([])
    expect(extractSuggestions('Use `suggestion` blocks')).toEqual([])
    expect(extractSuggestions('```suggestionish\nx\n```')).toEqual([])
  })

  test('the info string is case-insensitive; an unclosed fence runs to the end', () => {
    expect(extractSuggestions('```Suggestion\nx')).toEqual([{ lines: ['x'] }])
  })
})

describe('suggestionLines, insert text, rows', () => {
  test('a rendered block text becomes lines', () => {
    expect(suggestionLines('a\nb\n')).toEqual(['a', 'b'])
    expect(suggestionLines('')).toEqual([])
    expect(suggestionLines('x\n\n')).toEqual(['x', ''])
    expect(suggestionLines('\n')).toEqual([''])
    expect(suggestionText([''])).toBe('\n')
    expect(suggestionText([])).toBe('')
    expect(suggestionLines(suggestionText(['a', '', 'b']))).toEqual(['a', '', 'b'])
  })

  test('the insert keeps the lines exactly and selects them', () => {
    const insert = suggestionInsert(['  if (x) {', '\treturn'])
    expect(insert.text).toBe('```suggestion\n  if (x) {\n\treturn\n```')
    expect(insert.text.slice(insert.innerStart, insert.innerEnd)).toBe('  if (x) {\n\treturn')
  })

  test('lines that contain a fence get a longer one', () => {
    expect(suggestionInsert(['```ts']).text).toBe('````suggestion\n```ts\n````')
  })

  test('rows: the anchored lines removed, then the suggestion added', () => {
    expect(suggestionRows(['a', 'b'], ['c'])).toEqual([
      { kind: 'removed', text: 'a' },
      { kind: 'removed', text: 'b' },
      { kind: 'added', text: 'c' },
    ])
    expect(suggestionRows(['a'], [])).toEqual([{ kind: 'removed', text: 'a' }])
  })
})

describe('applySuggestion', () => {
  const cases: [string, string, number, number, string, string][] = [
    ['LF, single line', 'a\nb\nc\n', 2, 2, 'B', 'a\nB\nc\n'],
    ['CRLF kept', 'a\r\nb\r\nc\r\n', 2, 2, 'B1\nB2', 'a\r\nB1\r\nB2\r\nc\r\n'],
    ['BOM kept', `${BOM}a\nb\n`, 1, 1, 'A', `${BOM}A\nb\n`],
    ['no final newline kept', 'a\nb', 2, 2, 'B', 'a\nB'],
    ['final newline kept', 'a\nb\n', 1, 2, 'x', 'x\n'],
    ['range', 'a\nb\nc\nd\n', 2, 3, 'X', 'a\nX\nd\n'],
    ['deletion', 'a\nb\nc\n', 2, 2, '', 'a\nc\n'],
    ['one empty line', 'a\nb\nc\n', 2, 2, '\n', 'a\n\nc\n'],
    ['last line of file', 'a\nb\nc', 3, 3, 'C\nD', 'a\nb\nC\nD'],
    ['first line', 'a\nb\n', 1, 1, '  indented', '  indented\nb\n'],
    ['delete everything', 'a\n', 1, 1, '', ''],
    ['CRLF suggestion text in an LF file', 'a\nb\n', 1, 1, 'x\r\ny', 'x\ny\nb\n'],
    ['BOM + CRLF + no final newline', `${BOM}a\r\nb`, 2, 2, 'c', `${BOM}a\r\nc`],
  ]
  test.each(cases)('%s', (_name, file, start, end, suggestion, expected) => {
    const result = applySuggestion(bytes(file), start, end, suggestion)
    expect(result.ok).toBe(true)
    if (result.ok) expect(text(result.bytes)).toBe(expected)
  })

  test('the BOM bytes are written back exactly', () => {
    const result = applySuggestion(bytes(`${BOM}a\n`), 1, 1, 'b')
    expect(result.ok && Array.from(result.bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf])
  })

  test('lines outside the file are refused', () => {
    expect(applySuggestion(bytes('a\n'), 2, 2, 'x')).toEqual({ ok: false, reason: 'out-of-range' })
    expect(applySuggestion(bytes('a\nb\n'), 2, 1, 'x')).toEqual({
      ok: false,
      reason: 'out-of-range',
    })
    expect(applySuggestion(bytes('a\n'), 0, 1, 'x')).toEqual({ ok: false, reason: 'out-of-range' })
  })

  test('only UTF-8 text: invalid UTF-8 or a NUL byte is refused', () => {
    expect(applySuggestion(new Uint8Array([0x61, 0xff, 0x0a]), 1, 1, 'x')).toEqual({
      ok: false,
      reason: 'not-text',
    })
    expect(applySuggestion(new Uint8Array([0x61, 0x00, 0x0a]), 1, 1, 'x')).toEqual({
      ok: false,
      reason: 'not-text',
    })
  })

  test('multi-byte characters survive', () => {
    const result = applySuggestion(bytes('é\n✓\n'), 2, 2, '✗ ünïcode')
    expect(result.ok && text(result.bytes)).toBe('é\n✗ ünïcode\n')
  })
})

describe('reading lines and the commit', () => {
  test('lines of a file for the line check', () => {
    const read = readTextFile(bytes(`${BOM}a\r\nb\r\nc`))
    expect(read.ok).toBe(true)
    if (!read.ok) return
    expect(read.file).toEqual({
      lines: ['a', 'b', 'c'],
      bom: true,
      eol: '\r\n',
      finalNewline: false,
    })
    expect(linesOf(read.file, 2, 3)).toEqual(['b', 'c'])
    expect(linesOf(read.file, 3, 4)).toBeNull()
    expect(sameLines(['b'], ['b'])).toBe(true)
    expect(sameLines(['b'], ['b '])).toBe(false)
  })

  test('base64 of the bytes and the default message', () => {
    expect(toBase64(bytes('const a = 1\n'))).toBe('Y29uc3QgYSA9IDEK')
    expect(toBase64(new Uint8Array(100_000).fill(65)).length).toBe(133_336)
    expect(
      suggestionCommitMessage({ reviewer: 'Ada Reviewer', pullRequestId: 7, threadId: 101 }),
    ).toBe('Apply suggestion from Ada Reviewer\n\nPull request #7, thread 101')
  })
})
