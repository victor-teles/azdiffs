import { describe, expect, test } from 'bun:test'
import {
  DEFAULT_SETTINGS,
  loadSettings,
  normalizeServerUrl,
  parseSettings,
  saveSettings,
} from './settings.ts'
import { memoryStorage } from './testing/memory-storage.ts'

describe('normalizeServerUrl', () => {
  const accepted: [string, string][] = [
    ['http://127.0.0.1:4747', 'http://127.0.0.1:4747'],
    ['127.0.0.1:5000', 'http://127.0.0.1:5000'],
    ['localhost:4747', 'http://localhost:4747'],
    ['  http://LOCALHOST:4747/  ', 'http://localhost:4747'],
    ['http://127.0.0.1', 'http://127.0.0.1'],
  ]
  for (const [input, origin] of accepted) {
    test(`accepts ${input.trim()}`, () => {
      expect(normalizeServerUrl(input)).toEqual({ ok: true, origin })
    })
  }

  const rejected: [string, string][] = [
    ['an empty value', '   '],
    ['https', 'https://127.0.0.1:4747'],
    ['a remote host', 'http://devbox.example.com:4747'],
    ['a path', 'http://127.0.0.1:4747/contoso'],
    ['a query', 'http://127.0.0.1:4747?x=1'],
    ['credentials', 'http://user:pass@127.0.0.1:4747'],
    ['another scheme', 'ftp://127.0.0.1:4747'],
    ['an invalid port', 'http://127.0.0.1:99999'],
  ]
  for (const [name, input] of rejected) {
    test(`rejects ${name}`, () => {
      expect(normalizeServerUrl(input).ok).toBe(false)
    })
  }
})

describe('settings storage', () => {
  test('defaults when nothing is saved', async () => {
    expect(await loadSettings(memoryStorage())).toEqual(DEFAULT_SETTINGS)
  })

  test('round-trips saved settings', async () => {
    const storage = memoryStorage()
    const saved = { enabled: false, serverUrl: 'http://localhost:5000', notify: false }
    await saveSettings(storage, saved)
    expect(await loadSettings(storage)).toEqual(saved)
  })

  test('settings saved before notifications existed notify by default', () => {
    expect(parseSettings({ enabled: false, serverUrl: 'http://127.0.0.1:4747' })).toEqual({
      enabled: false,
      serverUrl: 'http://127.0.0.1:4747',
      notify: true,
    })
  })

  test('replaces an invalid saved address with the default', () => {
    expect(parseSettings({ enabled: true, serverUrl: 'http://evil.test' })).toEqual(
      DEFAULT_SETTINGS,
    )
    expect(parseSettings('nonsense')).toEqual(DEFAULT_SETTINGS)
  })
})
