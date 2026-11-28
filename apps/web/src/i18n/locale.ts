// The page's language: the one the reader chose (remembered in this browser), else the
// first of the browser's preferred languages azdiffs speaks, else English. Changing it
// updates `<html lang>` and every component reading it through `useLocale`/`useT`.

export const LOCALES = ['en', 'pt-BR', 'es'] as const
export type Locale = (typeof LOCALES)[number]

export const DEFAULT_LOCALE: Locale = 'en'

/** Each language in its own words, for the picker. */
export const LOCALE_NAMES: Readonly<Record<Locale, string>> = {
  en: 'English',
  'pt-BR': 'Português (Brasil)',
  es: 'Español',
}

const STORAGE_KEY = 'azdiffs.language'

export function isLocale(value: unknown): value is Locale {
  return LOCALES.some((locale) => locale === value)
}

/** The first tag azdiffs speaks, by language (`pt-PT` → `pt-BR`, `es-MX` → `es`), else null. */
export function matchLocale(tags: readonly string[]): Locale | null {
  for (const tag of tags) {
    const language = tag.toLowerCase().split(/[-_]/)[0]
    if (language === 'pt') return 'pt-BR'
    if (language === 'es') return 'es'
    if (language === 'en') return 'en'
  }
  return null
}

function browserTags(): readonly string[] {
  if (typeof navigator === 'undefined') return []
  if (Array.isArray(navigator.languages) && navigator.languages.length > 0) {
    return navigator.languages
  }
  return typeof navigator.language === 'string' ? [navigator.language] : []
}

function storedLocale(): Locale | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY)
    return isLocale(value) ? value : null
  } catch {
    return null
  }
}

/** The language a fresh page starts in. Outside a browser (unit tests): English. */
export function detectLocale(): Locale {
  if (typeof window === 'undefined') return DEFAULT_LOCALE
  return storedLocale() ?? matchLocale(browserTags()) ?? DEFAULT_LOCALE
}

let current: Locale = detectLocale()
const listeners = new Set<() => void>()

function applyToDocument(locale: Locale): void {
  if (typeof document !== 'undefined') document.documentElement.lang = locale
}
applyToDocument(current)

export function getLocale(): Locale {
  return current
}

/** Switches the page's language and remembers the choice in this browser. */
export function setLocale(locale: Locale): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, locale)
  } catch {
    // Storage disabled: the choice lasts until the page is reloaded.
  }
  if (locale === current) return
  current = locale
  applyToDocument(locale)
  for (const listener of listeners) listener()
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
