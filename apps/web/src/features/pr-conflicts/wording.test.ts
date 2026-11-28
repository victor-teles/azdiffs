import { afterEach, describe, expect, test } from 'bun:test'
import { AzureDevOpsError } from '@azdiffs/azure-devops'
import { setLocale } from '../../i18n/locale.ts'
import { describeDecision } from './choices.ts'
import { failureText } from './save.ts'
import { ago, autoText, branchNames } from './wording.ts'

const names = branchNames('scratch/feature', 'dev')
const now = Date.parse('2026-11-28T12:00:00Z')

afterEach(() => setLocale('en'))

describe('the Conflicts tab in other languages', () => {
  test('ages', () => {
    setLocale('pt-BR')
    expect(ago('2026-11-28T11:58:00Z', now)).toBe('há 2 min')
    expect(ago('2026-11-28T09:00:00Z', now)).toBe('há 3 h')
    setLocale('es')
    expect(ago('2026-11-28T11:59:59Z', now)).toBe('justo ahora')
    expect(ago('2026-11-28T11:55:00Z', now)).toBe('hace 5 min')
  })

  test('decisions and auto-fill reasons count and name branches', () => {
    setLocale('pt-BR')
    expect(describeDecision({ kind: 'lines', source: [0], target: [] }, names.short)).toBe(
      '1 linha escolhida',
    )
    expect(describeDecision({ kind: 'lines', source: [0, 1], target: [2] }, names.short)).toBe(
      '3 linhas escolhidas',
    )
    setLocale('es')
    expect(describeDecision({ kind: 'both', first: 'target' }, names.short)).toBe(
      'Se usaron ambas versiones, dev primero',
    )
    expect(autoText({ reason: 'formatting-only', dropped: 'source' }, names)).toBe(
      'feature solo cambió espacios en blanco aquí; se usó la versión de dev',
    )
  })

  test('a failed save keeps the choices', () => {
    setLocale('pt-BR')
    const throttled = new AzureDevOpsError('rate-limited', 'slow down', 429)
    expect(
      failureText(
        { kind: 'failed', error: throttled, sent: true, saved: null },
        { method: 'pat', describe: () => 'unused' },
      ),
    ).toBe(
      'O Azure DevOps está limitando as requisições. Suas escolhas foram mantidas; tente de novo daqui a pouco.',
    )
  })
})
