import { formatDateTime, relativeTimeFormat } from '../i18n/format.ts'
import { messages } from '../i18n/index.ts'

const UNITS: readonly [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
]

/** "3 days ago", "just now" (in the page's language); empty for a missing date. */
export function relativeTime(iso: string | null, now = Date.now()): string {
  if (iso === null) return ''
  const time = Date.parse(iso)
  if (Number.isNaN(time)) return ''
  const seconds = Math.round((time - now) / 1000)
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) {
      return relativeTimeFormat().format(Math.round(seconds / size), unit)
    }
  }
  return messages().time.justNow
}

/** A full local date and time, for a tooltip. */
export function absoluteTime(iso: string | null): string {
  if (iso === null) return ''
  const time = Date.parse(iso)
  return Number.isNaN(time) ? '' : formatDateTime(time)
}

type ShortUnit = keyof Omit<ReturnType<typeof messages>['time']['short'], 'now'>

const SHORT_UNITS: readonly [ShortUnit, number][] = [
  ['years', 365 * 24 * 3600],
  ['months', 30 * 24 * 3600],
  ['weeks', 7 * 24 * 3600],
  ['days', 24 * 3600],
  ['hours', 3600],
  ['minutes', 60],
]

/** "5d", "1mo", "now": for dense lists, next to an absolute-time tooltip. */
export function shortRelativeTime(iso: string | null, now = Date.now()): string {
  if (iso === null) return ''
  const time = Date.parse(iso)
  if (Number.isNaN(time)) return ''
  const short = messages().time.short
  const seconds = Math.max(0, Math.round((now - time) / 1000))
  for (const [unit, size] of SHORT_UNITS) {
    if (seconds >= size) return short[unit](Math.floor(seconds / size))
  }
  return short.now
}
