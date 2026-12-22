// Going from a review guide to a line it cites (pure): whether the diff on screen shows that
// changed line. A line that is not there is reported, never swapped
// for one close by.
import type { FileDiffMetadata } from '@pierre/diffs'
import type { CitedLine } from '../pr-summary/changed-lines.ts'
import { isChangedLine, lineTextOf } from './diff-items.ts'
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
  if (isChangedLine(fileDiff, side, line)) return 'ready'
  return summary.whitespaceHidden ? 'hidden' : 'missing'
}
