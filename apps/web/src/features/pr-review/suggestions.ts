// Code suggestions in Azure DevOps' own format (pure): a fenced block with the info string
// `suggestion` whose content replaces the lines the thread is on (right side only). This
// module finds the blocks in a comment, builds the block "Suggest change" inserts, the
// before/after rows a suggestion shows, and the new file bytes when one is applied.
import { messages } from '../../i18n/index.ts'

/** One ```suggestion block: its replacement lines (empty = delete the lines). */
export interface SuggestionBlock {
  lines: string[]
}

const FENCE_OPEN = /^( {0,3})(`{3,}|~{3,})(.*)$/

/**
 * The ```suggestion blocks of a comment, in order. Fences are read as CommonMark reads
 * them (backticks or tildes, at most three spaces of indentation, a closing fence of the
 * same character at least as long, an unclosed fence runs to the end), so a suggestion
 * quoted inside another code block is not one.
 */
export function extractSuggestions(markdown: string): SuggestionBlock[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  const blocks: SuggestionBlock[] = []
  let index = 0
  while (index < lines.length) {
    const open = FENCE_OPEN.exec(lines[index] ?? '')
    index++
    if (open === null) continue
    const indent = (open[1] ?? '').length
    const fence = open[2] ?? '```'
    const info = (open[3] ?? '').trim()
    // A backtick fence's info string may not contain backticks.
    if (fence.startsWith('`') && info.includes('`')) continue
    const closing = new RegExp(`^ {0,3}${fence[0] === '`' ? '`' : '~'}{${fence.length},}\\s*$`)
    const content: string[] = []
    while (index < lines.length && !closing.test(lines[index] ?? '')) {
      content.push(stripIndent(lines[index] ?? '', indent))
      index++
    }
    index++ // the closing fence (or past the end)
    if (info.split(/\s+/)[0]?.toLowerCase() === 'suggestion') blocks.push({ lines: content })
  }
  return blocks
}

function stripIndent(line: string, indent: number): string {
  let removed = 0
  while (removed < indent && line[removed] === ' ') removed++
  return line.slice(removed)
}

/**
 * A suggestion's text → its replacement lines. The text is the block's content as written:
 * every line followed by a line break (the last one may omit it), so `''` deletes the
 * lines and `'\n'` replaces them with one empty line.
 */
export function suggestionLines(text: string): string[] {
  const normalized = text.replace(/\r\n?/g, '\n')
  if (normalized.length === 0) return []
  return normalized.replace(/\n$/, '').split('\n')
}

/** The inverse of `suggestionLines`. */
export function suggestionText(lines: readonly string[]): string {
  return lines.map((line) => `${line}\n`).join('')
}

/** What "Suggest change" inserts, and where the replacement lines are inside it. */
export interface SuggestionInsert {
  text: string
  /** The replacement lines' range within `text`, selected for editing. */
  innerStart: number
  innerEnd: number
}

/**
 * ```suggestion, the anchored lines as they are (indentation kept), ```. A longer fence is
 * used when the lines themselves contain one.
 */
export function suggestionInsert(lines: readonly string[]): SuggestionInsert {
  let longest = 0
  for (const line of lines) {
    const run = /^ {0,3}(`{3,})/.exec(line)?.[1]?.length ?? 0
    longest = Math.max(longest, run)
  }
  const fence = '`'.repeat(Math.max(3, longest + 1))
  const head = `${fence}suggestion\n`
  const inner = lines.join('\n')
  return {
    text: `${head}${inner}\n${fence}`,
    innerStart: head.length,
    innerEnd: head.length + inner.length,
  }
}

export type SuggestionRow = { kind: 'removed' | 'added'; text: string }

/** The anchored lines (removed) followed by the suggestion (added), as Azure DevOps shows it. */
export function suggestionRows(
  original: readonly string[],
  suggestion: readonly string[],
): SuggestionRow[] {
  return [
    ...original.map((text) => ({ kind: 'removed' as const, text })),
    ...suggestion.map((text) => ({ kind: 'added' as const, text })),
  ]
}

/** A file decoded as UTF-8 text, with what is needed to write it back byte for byte. */
export interface TextFile {
  lines: string[]
  bom: boolean
  eol: '\n' | '\r\n'
  /** The file ends with a line break. */
  finalNewline: boolean
}

export type TextFileResult = { ok: true; file: TextFile } | { ok: false; reason: 'not-text' }

const BOM = [0xef, 0xbb, 0xbf]

/** UTF-8 (with or without BOM) text only: invalid UTF-8 or a NUL byte is not text. */
export function readTextFile(bytes: Uint8Array): TextFileResult {
  if (bytes.includes(0)) return { ok: false, reason: 'not-text' }
  const bom = BOM.every((value, index) => bytes[index] === value)
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      bom ? bytes.subarray(3) : bytes,
    )
  } catch {
    return { ok: false, reason: 'not-text' }
  }
  const crlf = text.match(/\r\n/g)?.length ?? 0
  const lf = (text.match(/\n/g)?.length ?? 0) - crlf
  const eol = crlf > 0 && crlf >= lf ? '\r\n' : '\n'
  const finalNewline = text.endsWith('\n')
  const body = finalNewline ? text.replace(/\r?\n$/, '') : text
  const lines = text.length === 0 ? [] : body.split(/\r?\n/)
  return { ok: true, file: { lines, bom, eol, finalNewline } }
}

export function writeTextFile(file: TextFile): Uint8Array {
  const text =
    file.lines.length === 0
      ? ''
      : `${file.lines.join(file.eol)}${file.finalNewline ? file.eol : ''}`
  const encoded = new TextEncoder().encode(text)
  if (!file.bom) return encoded
  const out = new Uint8Array(encoded.length + 3)
  out.set(BOM, 0)
  out.set(encoded, 3)
  return out
}

export type ApplyResult =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; reason: 'not-text' | 'out-of-range' }

/**
 * The file with lines `startLine..endLine` (1-based, inclusive) replaced by the
 * suggestion. The file's BOM, line-ending style and final line break are kept; an empty
 * suggestion deletes the lines.
 */
export function applySuggestion(
  fileBytes: Uint8Array,
  startLine: number,
  endLine: number,
  suggestionText: string,
): ApplyResult {
  const read = readTextFile(fileBytes)
  if (!read.ok) return read
  const { file } = read
  if (
    !Number.isInteger(startLine) ||
    !Number.isInteger(endLine) ||
    startLine < 1 ||
    endLine < startLine ||
    endLine > file.lines.length
  ) {
    return { ok: false, reason: 'out-of-range' }
  }
  const replacement = suggestionLines(suggestionText)
  const lines = [
    ...file.lines.slice(0, startLine - 1),
    ...replacement,
    ...file.lines.slice(endLine),
  ]
  return { ok: true, bytes: writeTextFile({ ...file, lines }) }
}

/** Lines `startLine..endLine` of a text file, or null when the file has no such lines. */
export function linesOf(file: TextFile, startLine: number, endLine: number): string[] | null {
  if (startLine < 1 || endLine < startLine || endLine > file.lines.length) return null
  return file.lines.slice(startLine - 1, endLine)
}

export function sameLines(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((line, index) => line === b[index])
}

/** Base64 of raw bytes (no size limit from spreading into `String.fromCharCode`). */
export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

/** The default commit message of an applied suggestion, in the page's language (the author can edit it). */
export function suggestionCommitMessage(input: {
  reviewer: string
  pullRequestId: number
  threadId: number
}): string {
  return messages().review.suggestion.commitMessage(
    input.reviewer,
    input.pullRequestId,
    input.threadId,
  )
}
