// Going from a review guide to a line it cites (pure): whether the diff on screen shows that
// changed line. A line that is not there is reported, never swapped
// for one close by.
import type { FileDiffMetadata } from '@pierre/diffs'
import type { CitedLine } from '../pr-summary/changed-lines.ts'
import { changeAtLine, lineTextOf } from './diff-items.ts'
import type { FileSummary } from './use-diff-items.ts'

/** Why a cited line cannot be shown. */
export type JumpProblem = 'hidden' | 'missing' | 'unavailable'

export function checkCitedLine({
  summary,
  fileDiff,
  cited,
  revealed,
}: {
  summary: Pick<FileSummary, 'notice' | 'stats' | 'whitespaceHidden'> | undefined
  fileDiff: FileDiffMetadata
  cited: Omit<CitedLine, 'path'>
  /** The reviewer asked to see this file's whitespace changes: wait for that diff. */
  revealed: boolean
}): 'ready' | 'waiting' | JumpProblem {
  if (summary === undefined) return 'unavailable'
  const notice = summary.notice?.kind
  if (notice === 'error' || notice === 'binary' || notice === 'too-large') return 'unavailable'
  if (summary.stats === null) return 'waiting'
  if (revealed && summary.whitespaceHidden) return 'waiting'
  const { side, line, quote } = cited
  if (lineTextOf(fileDiff, side, line) !== quote) return 'missing'
  if (changeAtLine(fileDiff, side, line) !== null) return 'ready'
  return summary.whitespaceHidden ? 'hidden' : 'missing'
}

const closingDelimiter = new Map([
  ['{', '}'],
  ['[', ']'],
  ['(', ')'],
  [':', ''],
])

/**
 * Find the nearest indented block around the citation. Only use a complete block
 * inside the visible hunk. If its boundaries are unclear, use the changed run.
 */
export function guideBlock(fileDiff: FileDiffMetadata, { side, line, quote }: CitedLine) {
  const change = changeAtLine(fileDiff, side, line)
  if (change === null || lineTextOf(fileDiff, side, line) !== quote) return null
  const { hunk, startLine, endLine } = change
  const added = side === 'additions'
  const lines = added ? fileDiff.additionLines : fileDiff.deletionLines
  const first = added ? hunk.additionStart : hunk.deletionStart
  const last = first + (added ? hunk.additionCount : hunk.deletionCount) - 1
  const text = (n: number) => lines[n - 1] ?? ''
  const indent = (n: number) => text(n).search(/\S/)
  const fallback = { startLine, endLine }

  // The citation can be the header, an inner statement, or the closing delimiter.
  const depth = indent(line)
  const onCloser = /^[}\])]/.test(quote.trimStart())
  let start = line
  if (!closingDelimiter.has(quote.trimEnd().slice(-1))) {
    start--
    while (start >= first) {
      const level = indent(start)
      if (level >= 0 && (level < depth || (onCloser && level === depth))) break
      start--
    }
  }
  if (start < first) return fallback
  const close = closingDelimiter.get(text(start).trimEnd().slice(-1))
  if (close === undefined) return fallback

  const level = indent(start)
  let end = start
  for (let n = start + 1; n <= last; n++) {
    const next = indent(n)
    if (next < 0) continue
    if (next > level) {
      end = n
      continue
    }
    // A Python or YAML block ends before the next sibling. Include a matching
    // closing delimiter in languages that have one.
    if (close === '')
      return end > start && end >= line ? { startLine: start, endLine: end } : fallback
    if (n < line || next !== level || !text(n).trimStart().startsWith(close)) return fallback
    return { startLine: start, endLine: n }
  }
  if (close === '' && last === lines.length && end > start)
    return { startLine: start, endLine: end }
  return fallback
}
