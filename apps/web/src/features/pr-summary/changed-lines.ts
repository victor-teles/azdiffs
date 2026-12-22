// The changed lines of one file's unified diff, by side and line number (pure). A review
// guide cites these lines; anything else it cites is thrown away.
import type { DiffSide } from '../pr-files/thread-anchors.ts'

/** Line number in that side's version → the line's text, without `+`/`-` or its line break. */
export type ChangedLines = Readonly<Record<DiffSide, ReadonlyMap<number, string>>>

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/

/**
 * Walks the hunks of one file's patch. The counts in each `@@` header say where a hunk
 * ends, so a changed line that itself looks like a patch header (`--- a/x`) is still a
 * line. Context lines move both counters but are not changes.
 */
export function indexChangedLines(patch: string): ChangedLines {
  const additions = new Map<number, string>()
  const deletions = new Map<number, string>()
  let oldLine = 0
  let newLine = 0
  let oldLeft = 0
  let newLeft = 0
  for (const raw of patch.split('\n')) {
    if (oldLeft === 0 && newLeft === 0) {
      const header = HUNK_HEADER.exec(raw)
      if (header === null) continue
      oldLine = Number(header[1])
      oldLeft = Number(header[2] ?? 1)
      newLine = Number(header[3])
      newLeft = Number(header[4] ?? 1)
      continue
    }
    const text = raw.slice(1).replace(/\r$/, '')
    if (raw.startsWith('+')) {
      additions.set(newLine++, text)
      newLeft--
    } else if (raw.startsWith('-')) {
      deletions.set(oldLine++, text)
      oldLeft--
    } else if (!raw.startsWith('\\')) {
      oldLine++
      newLine++
      oldLeft--
      newLeft--
    }
  }
  return { additions, deletions }
}

/** A changed line that something in a guide points to. */
export interface CitedLine {
  path: string
  side: DiffSide
  line: number
  /** The line as the diff has it, never the tool's copy of it. */
  quote: string
}

/** Tells changed lines apart; never equal to a path. */
export function lineId({ path, side, line }: Omit<CitedLine, 'quote'>): string {
  return JSON.stringify([path, side, line])
}

/**
 * The changed line a reference names, when the reference's text is that line (outer
 * whitespace aside). Null otherwise: a near match is never moved to the right line.
 */
export function citedLine(
  path: string,
  lines: ChangedLines | undefined,
  { side, line, quote }: Omit<CitedLine, 'path'>,
): CitedLine | null {
  const text = lines?.[side].get(line)
  return text !== undefined && text.trim() === quote ? { path, side, line, quote: text } : null
}
