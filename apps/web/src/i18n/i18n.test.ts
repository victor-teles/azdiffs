import { afterEach, describe, expect, test } from 'bun:test'
import { formatNumber } from './format.ts'
import { CATALOGS, getLocale, messages } from './index.ts'
import { detectLocale, LOCALES, matchLocale, setLocale } from './locale.ts'

afterEach(() => setLocale('en'))

describe('matchLocale', () => {
  test('the first preferred language azdiffs speaks wins, by language', () => {
    expect(matchLocale(['pt-BR', 'en-US'])).toBe('pt-BR')
    expect(matchLocale(['pt-PT'])).toBe('pt-BR')
    expect(matchLocale(['pt'])).toBe('pt-BR')
    expect(matchLocale(['es-MX', 'en'])).toBe('es')
    expect(matchLocale(['es_ES'])).toBe('es')
    expect(matchLocale(['fr-FR', 'de', 'es-AR', 'en'])).toBe('es')
    expect(matchLocale(['en-GB', 'pt-BR'])).toBe('en')
  })

  test('nothing it speaks: null', () => {
    expect(matchLocale([])).toBeNull()
    expect(matchLocale(['fr-FR', 'ja'])).toBeNull()
  })
})

test('outside a browser the page starts in English', () => {
  expect(detectLocale()).toBe('en')
})

test('setLocale switches the words and the number format', () => {
  expect(messages().language.label).toBe('Language')
  setLocale('pt-BR')
  expect(getLocale()).toBe('pt-BR')
  expect(messages().language.label).toBe('Idioma')
  expect(formatNumber(1234.5)).toBe('1.234,5')
  setLocale('es')
  expect(messages().time.short.now).toBe('ahora')
})

/** Every key path with the kind of its value. */
function shape(value: unknown, path = ''): string[] {
  if (typeof value === 'function') return [`${path}:function`]
  if (typeof value === 'string') return [`${path}:string`]
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([key, child]) => shape(child, `${path}.${key}`))
  }
  return [`${path}:${typeof value}`]
}

function emptyStrings(value: unknown, path = ''): string[] {
  if (typeof value === 'string') return value.trim().length === 0 ? [path] : []
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([key, child]) => emptyStrings(child, `${path}.${key}`))
  }
  return []
}

describe('catalogs', () => {
  test('every language has exactly the English keys, with the same kinds of values', () => {
    const english = shape(CATALOGS.en).sort()
    expect(english.length).toBeGreaterThan(500)
    for (const locale of LOCALES) {
      expect(shape(CATALOGS[locale]).sort()).toEqual(english)
    }
  })

  test('no message is empty', () => {
    for (const locale of LOCALES) expect(emptyStrings(CATALOGS[locale])).toEqual([])
  })
})
