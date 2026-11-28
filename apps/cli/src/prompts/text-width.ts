// Terminal column widths without a dependency. Wide characters (CJK, Hangul, fullwidth
// forms, most emoji) count as two columns. The ranges are deliberately generous: a
// character counted too wide only makes a line end a little early, never wrap.

/** SGR color sequences the prompts add themselves (`ESC [ … m`); zero columns. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching escape sequences is the point.
const SGR = /\u001b\[[0-9;]*m/y

const WIDE_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x1100, 0x115f],
  [0x231a, 0x231b],
  [0x2329, 0x232a],
  [0x23e9, 0x23f3],
  [0x25fd, 0x25fe],
  // Emoji in Miscellaneous Symbols and Dingbats; the rest of that block (arrows, `❯`) is narrow.
  [0x2614, 0x2615],
  [0x2648, 0x2653],
  [0x267f, 0x267f],
  [0x2693, 0x2693],
  [0x26a1, 0x26a1],
  [0x26aa, 0x26ab],
  [0x26bd, 0x26be],
  [0x26c4, 0x26c5],
  [0x26ce, 0x26ce],
  [0x26d4, 0x26d4],
  [0x26ea, 0x26ea],
  [0x26f2, 0x26f5],
  [0x26fa, 0x26fd],
  [0x2705, 0x2705],
  [0x270a, 0x270b],
  [0x2728, 0x2728],
  [0x274c, 0x274c],
  [0x274e, 0x274e],
  [0x2753, 0x2755],
  [0x2757, 0x2757],
  [0x2795, 0x2797],
  [0x27b0, 0x27b0],
  [0x27bf, 0x27bf],
  [0x2b1b, 0x2b55],
  [0x2e80, 0x303e],
  [0x3041, 0x33ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xa000, 0xa4cf],
  [0xa960, 0xa97f],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe10, 0xfe19],
  [0xfe30, 0xfe6f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x1f000, 0x1faff],
  [0x20000, 0x3fffd],
]

/** Columns one code point takes. */
export function charWidth(codePoint: number): number {
  if (codePoint < 0x1100) return 1
  for (const [start, end] of WIDE_RANGES) {
    if (codePoint < start) return 1
    if (codePoint <= end) return 2
  }
  return 1
}

interface Piece {
  text: string
  width: number
}

/** Splits text into code points (with their widths) and zero-width SGR sequences. */
function pieces(text: string): Piece[] {
  const result: Piece[] = []
  let index = 0
  while (index < text.length) {
    SGR.lastIndex = index
    const match = SGR.exec(text)
    if (match !== null) {
      result.push({ text: match[0], width: 0 })
      index += match[0].length
      continue
    }
    const codePoint = text.codePointAt(index) ?? 0
    const char = String.fromCodePoint(codePoint)
    result.push({ text: char, width: charWidth(codePoint) })
    index += char.length
  }
  return result
}

/** Columns the text takes in a terminal (SGR color sequences take none). */
export function displayWidth(text: string): number {
  let width = 0
  for (const piece of pieces(text)) width += piece.width
  return width
}

const RESET = '\u001b[0m'

/**
 * Cuts text to at most `width` columns, ending it with `…` when cut. Color sequences
 * are kept whole; a cut inside colored text is followed by a reset.
 */
export function truncateToWidth(text: string, width: number): string {
  if (displayWidth(text) <= width) return text
  if (width <= 0) return ''
  let used = 0
  let out = ''
  let colored = false
  for (const piece of pieces(text)) {
    if (piece.width === 0) {
      out += piece.text
      colored = piece.text !== RESET
      continue
    }
    if (used + piece.width > width - 1) break
    out += piece.text
    used += piece.width
  }
  return `${out}…${colored ? RESET : ''}`
}

/** Pads with spaces on the right to `width` columns (text already that wide is unchanged). */
export function padEndToWidth(text: string, width: number): string {
  return text + ' '.repeat(Math.max(0, width - displayWidth(text)))
}

/** Pads with spaces on the left to `width` columns. */
export function padStartToWidth(text: string, width: number): string {
  return ' '.repeat(Math.max(0, width - displayWidth(text))) + text
}
