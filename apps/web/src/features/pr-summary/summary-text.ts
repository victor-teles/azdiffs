// The words of the AI cards that depend on data: the provider note, the coverage line and
// the error lines (pure, in the page's language).
import { messages } from '../../i18n/index.ts'
import type { AiTool, Summary, SummaryErrorKind } from './api.ts'
import type { Operation } from './use-summary.ts'

/** `Sends this pull request's changes to Anthropic (Claude Code)` */
export function providerNote(tool: AiTool): string {
  return messages().summary.providerNote(tool.provider, tool.name)
}

/** `Covers 80 of 120 files (12 generated, 3 binary, 25 over the size limit)`, or null when nothing was left out. */
export function coverageText(coverage: Summary['coverage']): string | null {
  if (coverage.included >= coverage.total) return null
  const words = messages().summary.coverage
  const { generated, binary, unavailable } = coverage.skipped
  const oversized = coverage.skipped['too-large'] + coverage.skipped['over-budget']
  const reasons = [
    [generated, words.generated],
    [binary, words.binary],
    [oversized, words.oversized],
    [unavailable, words.unavailable],
  ] as const
  const detail = reasons
    .filter(([count]) => count > 0)
    .map(([count, word]) => word(count))
    .join(', ')
  return words.covers(coverage.included, coverage.total, detail)
}

/** Must match the server's limits (apps/cli/src/ai/run-tool.ts). */
const TIMEOUT_MINUTES: Readonly<Record<Operation, number>> = { summary: 3, guide: 5 }

/** One line saying what went wrong and what to do. */
export function errorText(
  kind: SummaryErrorKind,
  tool: AiTool,
  operation: Operation = 'summary',
): string {
  const errors = messages().summary.errors
  if (operation === 'guide') {
    const guideErrors = messages().guide.errors
    switch (kind) {
      case 'too-large':
        return guideErrors.tooLarge
      case 'failed':
        return guideErrors.failed(tool.name)
      case 'nothing-to-summarize':
        return guideErrors.nothing
      case 'unusable-guide':
        return guideErrors.unusable(tool.name)
    }
  }
  switch (kind) {
    case 'tool-missing':
      return errors.toolMissing(tool.name)
    case 'not-signed-in':
      return errors.notSignedIn(tool.name, tool.id)
    case 'timeout':
      return errors.timeout(tool.name, TIMEOUT_MINUTES[operation])
    case 'too-large':
      return errors.tooLarge
    case 'busy':
      return errors.busy
    case 'failed':
    case 'unusable-guide':
      return errors.failed(tool.name)
    case 'nothing-to-summarize':
      return errors.nothingToSummarize
    case 'server':
      return errors.server
  }
}

/** `34s`, `2m 05s` */
export function elapsedText(milliseconds: number): string {
  const elapsed = messages().summary.elapsed
  const seconds = Math.max(0, Math.floor(milliseconds / 1000))
  if (seconds < 60) return elapsed.seconds(seconds)
  return elapsed.minutes(Math.floor(seconds / 60), String(seconds % 60).padStart(2, '0'))
}
