// Raw file bytes → text, or the reason the file is not shown as a diff (pure).

/** Larger files are not diffed until the reviewer asks ("Load diff"). */
export const MAX_DIFF_BYTES = 1024 * 1024
/** A longer line (minified code, data) makes the file "large" too. */
export const MAX_LINE_LENGTH = 20_000
/** Where binary detection looks for a NUL byte. */
const BINARY_SNIFF_BYTES = 8 * 1024

export type FileContent =
  | { kind: 'text'; text: string }
  | { kind: 'binary' }
  | { kind: 'too-large'; reason: 'size' | 'long-line'; bytes: number }

export interface DecodeOptions {
  /** Skip the size and line-length limits (the reviewer chose "Load diff"). */
  ignoreLimits?: boolean
}

export function decodeFileContent(input: Uint8Array, options: DecodeOptions = {}): FileContent {
  if (input.byteLength === 0) return { kind: 'text', text: '' }

  const utf16 = utf16Encoding(input)
  if (utf16 === null && input.subarray(0, BINARY_SNIFF_BYTES).includes(0)) {
    return { kind: 'binary' }
  }
  if (!options.ignoreLimits && input.byteLength > MAX_DIFF_BYTES) {
    return { kind: 'too-large', reason: 'size', bytes: input.byteLength }
  }

  // TextDecoder drops a matching byte-order mark by default.
  const text = new TextDecoder(utf16 ?? 'utf-8').decode(input)
  if (!options.ignoreLimits && longestLine(text) > MAX_LINE_LENGTH) {
    return { kind: 'too-large', reason: 'long-line', bytes: input.byteLength }
  }
  return { kind: 'text', text }
}

/** UTF-16 is recognized by its byte-order mark only (common from Windows toolchains). */
function utf16Encoding(input: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  if (input.byteLength < 2) return null
  if (input[0] === 0xff && input[1] === 0xfe) return 'utf-16le'
  if (input[0] === 0xfe && input[1] === 0xff) return 'utf-16be'
  return null
}

function longestLine(text: string): number {
  let longest = 0
  let start = 0
  while (start <= text.length) {
    let end = text.indexOf('\n', start)
    if (end === -1) end = text.length
    if (end - start > longest) longest = end - start
    start = end + 1
  }
  return longest
}
