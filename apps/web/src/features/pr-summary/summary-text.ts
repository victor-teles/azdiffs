// The words of the Summary card that depend on data: the provider note, the coverage
// line and the error lines (pure).
import type { AiTool, Summary, SummaryErrorKind } from './api.ts'

/** `Sends this pull request's changes to Anthropic (Claude Code)` */
export function providerNote(tool: AiTool): string {
  return `Sends this pull request's changes to ${tool.provider} (${tool.name})`
}

/** `Covers 80 of 120 files (12 generated, 3 binary, 25 over the size limit)`, or null when nothing was left out. */
export function coverageText(coverage: Summary['coverage']): string | null {
  if (coverage.included >= coverage.total) return null
  const { generated, binary, unavailable } = coverage.skipped
  const oversized = coverage.skipped['too-large'] + coverage.skipped['over-budget']
  const reasons = [
    [generated, 'generated'],
    [binary, 'binary'],
    [oversized, 'over the size limit'],
    [unavailable, 'could not be loaded'],
  ] as const
  const detail = reasons
    .filter(([count]) => count > 0)
    .map(([count, word]) => `${count} ${word}`)
    .join(', ')
  const files = coverage.total === 1 ? 'file' : 'files'
  return `Covers ${coverage.included} of ${coverage.total} ${files}${detail.length > 0 ? ` (${detail})` : ''}`
}

/** One line saying what went wrong and what to do. */
export function errorText(kind: SummaryErrorKind, tool: AiTool): string {
  switch (kind) {
    case 'tool-missing':
      return `${tool.name} was not found. Install it, then try again.`
    case 'not-signed-in':
      return `${tool.name} is not signed in. Run ${tool.id} once in a terminal to sign in.`
    case 'timeout':
      return `${tool.name} took longer than 3 minutes and was stopped.`
    case 'too-large':
      return 'These changes are too large to summarize.'
    case 'busy':
      return 'Another summary is running. Try again when it is done.'
    case 'failed':
      return `${tool.name} could not summarize these changes.`
    case 'nothing-to-summarize':
      return 'Nothing to summarize: every changed file was left out or could not be loaded.'
    case 'server':
      return 'azdiffs did not answer. Check that it is still running in your terminal.'
  }
}

/** `34s`, `2m 05s` */
export function elapsedText(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000))
  if (seconds < 60) return `${seconds}s`
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`
}
