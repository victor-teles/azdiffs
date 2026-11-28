// Numbers, dates and relative times in the page's language (Intl, cached per language).
import { getLocale, type Locale } from './locale.ts'

const numberFormats = new Map<Locale, Intl.NumberFormat>()

/** `1,234` / `1.234` */
export function formatNumber(value: number, locale: Locale = getLocale()): string {
  let format = numberFormats.get(locale)
  if (format === undefined) {
    format = new Intl.NumberFormat(locale)
    numberFormats.set(locale, format)
  }
  return format.format(value)
}

const relativeFormats = new Map<Locale, Intl.RelativeTimeFormat>()

export function relativeTimeFormat(locale: Locale = getLocale()): Intl.RelativeTimeFormat {
  let format = relativeFormats.get(locale)
  if (format === undefined) {
    format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'long' })
    relativeFormats.set(locale, format)
  }
  return format
}

/** A full date and time, for a tooltip. */
export function formatDateTime(time: number, locale: Locale = getLocale()): string {
  return new Date(time).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
}

/** `Nov 28` / `28 de nov.` */
export function formatShortDate(time: number, locale: Locale = getLocale()): string {
  return new Date(time).toLocaleDateString(locale, { month: 'short', day: 'numeric' })
}

/** `a, b and c` / `a, b e c` */
export function formatList(items: readonly string[], locale: Locale = getLocale()): string {
  return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(items)
}
