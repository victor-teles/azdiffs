import { afterEach, describe, expect, test } from 'bun:test'
import { setLocale } from '../../i18n/locale.ts'
import type { AiTool, Summary } from './api.ts'
import { coverageText, elapsedText, errorText, providerNote } from './summary-text.ts'

describe('summary text', () => {
  const claude: AiTool = { id: 'claude', name: 'Claude Code', provider: 'Anthropic', models: [] }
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
      "Sends this pull request's changed files to Anthropic (Claude Code)",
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
    expect(errorText('timeout', claude, 'guide')).toContain('5 minutes')
  })

  describe('in other languages', () => {
    afterEach(() => setLocale('en'))

    test('coverage agrees with each count', () => {
      setLocale('pt-BR')
      expect(coverageText(coverage(1, 3, { generated: 1, unavailable: 1 }))).toBe(
        'Cobre 1 de 3 arquivos (1 gerado, 1 não pôde ser carregado)',
      )
      setLocale('es')
      expect(coverageText(coverage(0, 1, { binary: 1 }))).toBe('Cubre 0 de 1 archivo (1 binario)')
      expect(coverageText(coverage(2, 5, { unavailable: 3 }))).toBe(
        'Cubre 2 de 5 archivos (3 no se pudieron cargar)',
      )
    })

    test('elapsed time and an error line', () => {
      setLocale('pt-BR')
      expect(elapsedText(125_000)).toBe('2min 05s')
      expect(errorText('not-signed-in', claude)).toBe(
        'Claude Code não está conectado. Rode claude uma vez num terminal para entrar.',
      )
    })
  })

  test('elapsed time', () => {
    expect(elapsedText(34_400)).toBe('34s')
    expect(elapsedText(125_000)).toBe('2m 05s')
  })
})
