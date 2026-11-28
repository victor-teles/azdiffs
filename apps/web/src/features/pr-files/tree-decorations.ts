// What a file row of the tree shows in its decoration lane (pure): `+n −m` in the
// addition / deletion colors and, once viewed, a check; the title says it in words.
import type { FileTreeRowDecoration } from '@pierre/trees'
import { messages } from '../../i18n/index.ts'

/** A text decoration (the tree's text variant), with colored parts and a title. */
export type TextDecoration = FileTreeRowDecoration & {
  text: string
  title: string
  parts: { text: string; color: string }[]
}

const ADDED_COLOR = 'var(--azd-added)'
const DELETED_COLOR = 'var(--azd-deleted)'
const VIEWED_COLOR = 'var(--azd-muted)'

/** What a file row shows on its right: `+n −m` and, once viewed, a check titled "Viewed". */
export function rowDecoration(
  stats: { additions: number; deletions: number } | null | undefined,
  viewed: boolean,
): TextDecoration | null {
  const words = messages().files.tree
  const parts: { text: string; color: string }[] = []
  const titles: string[] = []
  if (stats !== null && stats !== undefined) {
    if (stats.additions > 0 || stats.deletions === 0) {
      parts.push({ text: `+${stats.additions}`, color: ADDED_COLOR })
    }
    if (stats.deletions > 0) {
      parts.push({
        text: `${parts.length > 0 ? '\u00a0' : ''}−${stats.deletions}`,
        color: DELETED_COLOR,
      })
    }
    titles.push(words.lineCounts(stats.additions, stats.deletions))
  }
  if (viewed) {
    parts.push({ text: `${parts.length > 0 ? '\u00a0' : ''}✓`, color: VIEWED_COLOR })
    titles.unshift(words.viewed)
  }
  if (parts.length === 0) return null
  return { text: parts.map((part) => part.text).join(''), parts, title: titles.join(' · ') }
}
