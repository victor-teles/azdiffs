import { describe, expect, test } from 'bun:test'
import type { AiTool, Summary } from './api.ts'
import { coverageText, elapsedText, errorText, providerNote } from './summary-text.ts'

describe('summary text', () => {
  const claude: AiTool = { id: 'claude', name: 'Claude Code', provider: 'Anthropic' }
  const coverage = (
    included: number,
    total: number,
    skipped: Partial<Summary['coverage']['skipped']> = {},
  ): Summary['coverage'] => ({
    included,
    total,
    skipped: {
      generated: 0,
      binary: 0,
      'too-large': 0,
      'over-budget': 0,
      unavailable: 0,
      ...skipped,
    },
  })

  test('the provider note names who receives the code', () => {
    expect(providerNote(claude)).toBe(
      "Sends this pull request's changes to Anthropic (Claude Code)",
    )
  })

  test('the coverage line appears only when files were left out', () => {
    expect(coverageText(coverage(3, 3))).toBeNull()
    expect(
      coverageText(
        coverage(80, 120, { generated: 12, binary: 3, 'too-large': 5, 'over-budget': 20 }),
      ),
    ).toBe('Covers 80 of 120 files (12 generated, 3 binary, 25 over the size limit)')
    expect(coverageText(coverage(0, 1, { unavailable: 1 }))).toBe(
      'Covers 0 of 1 file (1 could not be loaded)',
    )
  })

  test('error lines say what to do', () => {
    expect(errorText('not-signed-in', claude)).toBe(
      'Claude Code is not signed in. Run claude once in a terminal to sign in.',
    )
    expect(errorText('timeout', claude)).toContain('3 minutes')
  })

  test('elapsed time', () => {
    expect(elapsedText(34_400)).toBe('34s')
    expect(elapsedText(125_000)).toBe('2m 05s')
  })
})
